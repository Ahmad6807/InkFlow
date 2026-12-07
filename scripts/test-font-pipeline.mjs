/**
 * End-to-end proof that the font pipeline works.
 *
 * Start the app first (`npm run dev`), then run:
 *   npm run test:font
 *   npm run test:font -- http://127.0.0.1:3000
 *
 * The script draws dummy strokes, POSTs them to /api/fonts, downloads the
 * generated font, parses it with opentype.js to verify real glyph outlines and
 * Unicode mapping, exercises the document API, then deletes its test data.
 */

import opentype from "opentype.js";

const baseUrl = (process.argv[2] ?? "http://127.0.0.1:3000").replace(/\/$/, "");
const stamp = Date.now();
const fontName = `Pipeline Test ${stamp}`;
const testEmail = `pipeline-${stamp}@example.test`;
const testPassword = "pipeline-test-123";
const created = { fontId: null, documentId: null };
let cookie = "";

function stroke(points) {
  return points.map(([x, y], index) => ({ x, y, w: 12 + (index % 3) }));
}

const strokes = {
  a: [stroke([[96, 196], [112, 158], [140, 146], [168, 166], [170, 218]])],
  B: [
    stroke([[110, 88], [110, 232]]),
    stroke([[110, 150], [158, 142], [172, 168], [156, 196], [110, 206]]),
  ],
  7: [stroke([[100, 108], [184, 106], [132, 236]])],
  ".": [[{ x: 150, y: 232, w: 14 }]],
};

async function call(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...options.headers,
    },
  });
  const text = await response.text();
  let body = null;

  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }

  return { response, body };
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }

  console.log(`PASS  ${message}`);
}

async function main() {
  console.log(`Testing against ${baseUrl}\n`);

  // 0. Signed-out requests must be rejected, and signup must start a session.
  const anonymous = await fetch(`${baseUrl}/api/fonts`);
  assert(anonymous.status === 401, "signed-out API requests are rejected (401)");

  const signup = await call("/api/auth/signup", {
    method: "POST",
    body: JSON.stringify({
      name: "Pipeline Test",
      email: testEmail,
      password: testPassword,
    }),
  });
  assert(signup.response.status === 201, "POST /api/auth/signup creates an account");

  const setCookie =
    signup.response.headers.getSetCookie?.()[0] ??
    signup.response.headers.get("set-cookie");
  assert(Boolean(setCookie), "signup returns a session cookie");
  cookie = String(setCookie).split(";")[0];

  // 1. Compile and store a font from strokes.
  const createdFont = await call("/api/fonts", {
    method: "POST",
    body: JSON.stringify({ name: fontName, strokes }),
  });

  assert(createdFont.response.status === 201, "POST /api/fonts returns 201");
  const font = createdFont.body?.font;
  assert(Boolean(font?.id), "a font record was created");
  created.fontId = font.id;

  assert(
    font.fileUrl.startsWith(`/api/fonts/${font.id}/file`),
    "the record exposes a file URL",
  );
  assert(font.glyphCount === 4, "four drawn glyphs were recorded");

  // 2. Download the binary and parse it.
  const fileResponse = await fetch(`${baseUrl}${font.fileUrl}`, {
    headers: { Cookie: cookie },
  });
  assert(fileResponse.ok, "GET /api/fonts/:id/file returns 200");

  const contentType = fileResponse.headers.get("content-type") ?? "";
  assert(contentType.includes("font"), `font content type is ${contentType}`);

  const buffer = Buffer.from(await fileResponse.arrayBuffer());
  const tag = buffer.subarray(0, 4).toString("latin1");
  assert(
    tag === "OTTO" || buffer.readUInt32BE(0) === 0x00010000,
    `binary has a valid OpenType signature (${tag})`,
  );

  const parsed = opentype.parse(
    buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
  );

  assert(parsed.unitsPerEm === 1000, "font has 1000 units per em");

  for (const character of ["a", "B", "7", "."]) {
    const glyph = parsed.charToGlyph(character);
    assert(glyph.index > 0, `character "${character}" is mapped in the cmap`);
    assert(
      glyph.path.commands.length >= 3,
      `character "${character}" has a filled outline (${glyph.path.commands.length} commands)`,
    );
    assert(glyph.advanceWidth > 0, `character "${character}" has an advance width`);
  }

  // 3. A duplicate name must be rejected with a readable error.
  const duplicate = await call("/api/fonts", {
    method: "POST",
    body: JSON.stringify({ name: fontName, strokes }),
  });

  assert(duplicate.response.status === 409, "duplicate font name is rejected (409)");
  assert(
    typeof duplicate.body?.error === "string" && duplicate.body.error.length > 0,
    "the duplicate error is human readable",
  );

  // 4. Persistence: create, read, list, update, delete a document.
  const createdDocument = await call("/api/documents", {
    method: "POST",
    body: JSON.stringify({
      title: "Pipeline Test Page",
      content: "Hello handwriting.\nThis page proves the database flow.",
      fontId: font.id,
      fontName: font.name,
      fontSize: 22,
      lineHeight: 1.7,
      inkColor: "#22304a",
      paperStyle: "ruled",
    }),
  });

  assert(
    createdDocument.response.status === 201,
    "POST /api/documents returns 201",
  );
  const document = createdDocument.body?.document;
  created.documentId = document.id;

  const detail = await call(`/api/documents/${document.id}`);
  assert(
    detail.body?.document?.content.includes("Hello handwriting"),
    "GET /api/documents/:id returns the saved text",
  );
  assert(
    detail.body?.document?.fontId === font.id,
    "the saved page keeps its font relation",
  );

  const list = await call("/api/documents");
  assert(
    list.body.documents.some((item) => item.id === document.id),
    "the saved page appears in the list",
  );

  const updated = await call(`/api/documents/${document.id}`, {
    method: "PUT",
    body: JSON.stringify({
      title: "Pipeline Test Page (edited)",
      content: "Updated text.",
      fontId: font.id,
      fontName: font.name,
      fontSize: 26,
      lineHeight: 1.5,
      inkColor: "#1b1a17",
      paperStyle: "grid",
    }),
  });

  assert(
    updated.response.ok && updated.body?.document?.fontSize === 26,
    "PUT /api/documents/:id updates the page",
  );

  const deletedDocument = await call(`/api/documents/${document.id}`, {
    method: "DELETE",
  });
  assert(deletedDocument.response.ok, "DELETE /api/documents/:id removes the page");
  created.documentId = null;

  // 5. Edit the font (rename + redraw) so PATCH and regeneration are covered.
  const patched = await call(`/api/fonts/${font.id}`, {
    method: "PATCH",
    body: JSON.stringify({
      name: `${fontName} Edited`,
      strokes: { ...strokes, "1": [stroke([[140, 100], [140, 230]])] },
    }),
  });

  assert(
    patched.response.ok && patched.body?.font?.glyphCount === 5,
    "PATCH /api/fonts/:id rebuilds the TTF with the new glyph",
  );

  const refreshed = await fetch(
    `${baseUrl}/api/fonts/${font.id}/file?v=edited`,
    { headers: { Cookie: cookie } },
  );
  const refreshedBuffer = Buffer.from(await refreshed.arrayBuffer());
  const reparsed = opentype.parse(
    refreshedBuffer.buffer.slice(
      refreshedBuffer.byteOffset,
      refreshedBuffer.byteOffset + refreshedBuffer.byteLength,
    ),
  );

  assert(
    reparsed.charToGlyph("1").index > 0 && reparsed.charToGlyph("1").path.commands.length > 0,
    "the rebuilt binary contains the edited glyph",
  );

  console.log("\nAll font-pipeline checks passed.");
}

async function cleanup() {
  if (created.documentId) {
    await call(`/api/documents/${created.documentId}`, { method: "DELETE" }).catch(
      () => undefined,
    );
  }

  if (created.fontId) {
    await call(`/api/fonts/${created.fontId}`, { method: "DELETE" }).catch(
      () => undefined,
    );
  }

  // Remove the throwaway account so repeated runs do not accumulate users.
  try {
    process.loadEnvFile?.(".env");
    const { PrismaClient } = await import("@prisma/client");
    const prisma = new PrismaClient();
    await prisma.user.deleteMany({ where: { email: testEmail } });
    await prisma.$disconnect();
  } catch (error) {
    console.warn(
      "Could not remove the test account:",
      error instanceof Error ? error.message : error,
    );
  }
}

main()
  .catch((error) => {
    console.error(`\nFAIL  ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await cleanup();
  });
