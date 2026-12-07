import { requireUser } from "@/lib/auth";
import { compileFont } from "@/lib/font-builder";
import { prisma } from "@/lib/db";
import { sanitizeStrokes, validateFontName, type StrokeMap } from "@/lib/glyph-set";
import { json, jsonError, readJsonBody } from "@/lib/http";
import { summarizeFont } from "@/lib/types";

type RouteContext = { params: Promise<{ id: string }> };

/** GET /api/fonts/:id — the editable source (strokes) for the font builder. */
export async function GET(
  _request: Request,
  context: RouteContext,
): Promise<Response> {
  const auth = await requireUser();

  if (!auth.user) {
    return auth.response;
  }

  const { id } = await context.params;

  const font = await prisma.font.findFirst({
    where: { id, userId: auth.user.id },
    select: {
      id: true,
      name: true,
      strokes: true,
      glyphCount: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  if (!font) {
    return jsonError("That font could not be found.", 404);
  }

  let strokes: StrokeMap = {};

  try {
    const parsed = JSON.parse(font.strokes);
    const sanitized = sanitizeStrokes(parsed);
    if (sanitized.ok) {
      strokes = sanitized.strokes;
    }
  } catch {
    return jsonError("This font's stroke data is unreadable.", 500);
  }

  return json({
    font: {
      ...summarizeFont(font),
      strokes,
    },
  });
}

/**
 * PATCH /api/fonts/:id — rename and/or redraw glyphs. The TTF is rebuilt so the
 * change is immediately visible everywhere the font is used.
 */
export async function PATCH(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const auth = await requireUser();

  if (!auth.user) {
    return auth.response;
  }

  const userId = auth.user.id;
  const { id } = await context.params;
  const body = await readJsonBody(request);

  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return jsonError("Invalid request body.");
  }

  const payload = body as { name?: unknown; strokes?: unknown };

  const current = await prisma.font.findFirst({
    where: { id, userId },
    select: { id: true, name: true, nameKey: true, strokes: true },
  });

  if (!current) {
    return jsonError("That font could not be found.", 404);
  }

  let name = current.name;
  let nameKey = current.nameKey;

  if (payload.name !== undefined) {
    const validated = validateFontName(payload.name);
    if (!validated.ok) {
      return jsonError(validated.error);
    }

    if (validated.nameKey !== current.nameKey) {
      const clash = await prisma.font.findFirst({
        where: { userId, nameKey: validated.nameKey },
        select: { id: true },
      });

      if (clash && clash.id !== id) {
        return jsonError(
          `You already have a font named “${validated.name}”. Choose a different name.`,
          409,
        );
      }
    }

    name = validated.name;
    nameKey = validated.nameKey;
  }

  let strokesJson = current.strokes;
  let glyphCount: number | null = null;

  if (payload.strokes !== undefined) {
    const sanitized = sanitizeStrokes(payload.strokes);
    if (!sanitized.ok) {
      return jsonError(sanitized.error);
    }

    strokesJson = JSON.stringify(sanitized.strokes);
    glyphCount = sanitized.glyphCount;
  }

  let strokes: StrokeMap;

  try {
    const parsed = JSON.parse(strokesJson);
    const sanitized = sanitizeStrokes(parsed);

    if (!sanitized.ok) {
      return jsonError(sanitized.error);
    }

    strokes = sanitized.strokes;
    glyphCount = sanitized.glyphCount;
  } catch {
    return jsonError("This font's stroke data is unreadable.", 500);
  }

  let ttf: Uint8Array;

  try {
    ttf = compileFont(name, strokes);
  } catch (error) {
    console.error("Font rebuild failed:", error);
    return jsonError(
      "The font could not be rebuilt. Try drawing with fewer or shorter strokes.",
      500,
    );
  }

  try {
    const font = await prisma.font.update({
      where: { id },
      data: {
        name,
        nameKey,
        strokes: strokesJson,
        ttf: Buffer.from(ttf),
        ...(glyphCount === null ? {} : { glyphCount }),
      },
      select: {
        id: true,
        name: true,
        glyphCount: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    // Saved pages show a font-name snapshot; keep it in sync after a rename.
    if (name !== current.name) {
      await prisma.document.updateMany({
        where: { fontId: id, userId },
        data: { fontName: name },
      });
    }

    return json({ font: summarizeFont(font) });
  } catch (error) {
    console.error("Updating font failed:", error);
    return jsonError("The font could not be saved. Try again.", 500);
  }
}

/** DELETE /api/fonts/:id — saved pages keep their text and fall back to Caveat. */
export async function DELETE(
  _request: Request,
  context: RouteContext,
): Promise<Response> {
  const auth = await requireUser();

  if (!auth.user) {
    return auth.response;
  }

  const { id } = await context.params;

  const existing = await prisma.font.findFirst({
    where: { id, userId: auth.user.id },
    select: { id: true },
  });

  if (!existing) {
    return jsonError("That font could not be found.", 404);
  }

  await prisma.font.delete({ where: { id } });

  return json({ ok: true });
}
