import { requireUser } from "@/lib/auth";
import { compileFont } from "@/lib/font-builder";
import { prisma } from "@/lib/db";
import { clampLetterGap, clampWordGap } from "@/lib/font-spacing";
import { sanitizeStrokes, validateFontName, type StrokeMap } from "@/lib/glyph-set";
import { json, jsonError, readJsonBody } from "@/lib/http";
import { summarizeFont } from "@/lib/types";

type RouteContext = { params: Promise<{ id: string }> };

const FONT_SELECT = {
  id: true,
  name: true,
  glyphCount: true,
  createdAt: true,
  updatedAt: true,
  source: true,
  format: true,
  letterGap: true,
  wordGap: true,
} as const;

/** GET /api/fonts/:id — the editable source (strokes + Spacer) for the builder. */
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
      ...FONT_SELECT,
      strokes: true,
    },
  });

  if (!font) {
    return jsonError("That font could not be found.", 404);
  }

  let strokes: StrokeMap = {};

  if (font.source !== "uploaded") {
    try {
      const parsed = JSON.parse(font.strokes);
      const sanitized = sanitizeStrokes(parsed);
      if (sanitized.ok) {
        strokes = sanitized.strokes;
      }
    } catch {
      return jsonError("This font's stroke data is unreadable.", 500);
    }
  }

  return json({
    font: {
      ...summarizeFont(font),
      strokes,
    },
  });
}

/**
 * PATCH /api/fonts/:id — rename, redraw glyphs and/or change the Spacer gaps.
 * For a drawn font the TTF is rebuilt, so the change is immediately visible
 * everywhere the font is used. For an uploaded font the file is kept as it is,
 * and the gaps are applied as CSS in the editor and preview.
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

  const payload = body as {
    name?: unknown;
    strokes?: unknown;
    letterGap?: unknown;
    wordGap?: unknown;
  };

  const current = await prisma.font.findFirst({
    where: { id, userId },
    select: {
      id: true,
      name: true,
      nameKey: true,
      strokes: true,
      source: true,
      letterGap: true,
      wordGap: true,
    },
  });

  if (!current) {
    return jsonError("That font could not be found.", 404);
  }

  const isUploaded = current.source === "uploaded";

  if (isUploaded && payload.strokes !== undefined) {
    return jsonError(
      "An uploaded font cannot be redrawn. Change the Spacer or upload another file.",
    );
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

  const letterGap = clampLetterGap(payload.letterGap, current.letterGap);
  const wordGap = clampWordGap(payload.wordGap, current.wordGap);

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

  let ttf: Uint8Array | null = null;

  if (!isUploaded) {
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

    try {
      ttf = compileFont(name, strokes, { letterGap, wordGap });
    } catch (error) {
      console.error("Font rebuild failed:", error);
      return jsonError(
        "The font could not be rebuilt. Try drawing with fewer or shorter strokes.",
        500,
      );
    }
  }

  try {
    const font = await prisma.font.update({
      where: { id },
      data: {
        name,
        nameKey,
        strokes: strokesJson,
        letterGap,
        wordGap,
        ...(glyphCount === null ? {} : { glyphCount }),
        ...(ttf === null ? {} : { ttf: Buffer.from(ttf) }),
      },
      select: FONT_SELECT,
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
