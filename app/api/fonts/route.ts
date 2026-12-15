import { requireUser } from "@/lib/auth";
import { compileFont } from "@/lib/font-builder";
import { prisma } from "@/lib/db";
import {
  DRAWN_SPACING,
  clampLetterGap,
  clampWordGap,
} from "@/lib/font-spacing";
import { sanitizeStrokes, validateFontName } from "@/lib/glyph-set";
import { json, jsonError, readJsonBody } from "@/lib/http";
import { summarizeFont } from "@/lib/types";

/**
 * GET /api/fonts — every font the signed-in user has (drawn and uploaded).
 * POST /api/fonts — compile strokes into a TTF and store it for that user.
 */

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

export async function GET(): Promise<Response> {
  const auth = await requireUser();

  if (!auth.user) {
    return auth.response;
  }

  const fonts = await prisma.font.findMany({
    where: { userId: auth.user.id },
    orderBy: { createdAt: "desc" },
    select: FONT_SELECT,
  });

  return json({ fonts: fonts.map(summarizeFont) });
}

export async function POST(request: Request): Promise<Response> {
  const auth = await requireUser();

  if (!auth.user) {
    return auth.response;
  }

  const userId = auth.user.id;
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

  const name = validateFontName(payload.name);
  if (!name.ok) {
    return jsonError(name.error);
  }

  const strokes = sanitizeStrokes(payload.strokes);
  if (!strokes.ok) {
    return jsonError(strokes.error);
  }

  const letterGap = clampLetterGap(payload.letterGap, DRAWN_SPACING.letterGap);
  const wordGap = clampWordGap(payload.wordGap, DRAWN_SPACING.wordGap);

  const existing = await prisma.font.findFirst({
    where: { userId, nameKey: name.nameKey },
    select: { id: true },
  });

  if (existing) {
    return jsonError(
      `You already have a font named “${name.name}”. Choose a different name, or edit that font instead.`,
      409,
    );
  }

  let ttf: Uint8Array;

  try {
    ttf = compileFont(name.name, strokes.strokes, { letterGap, wordGap });
  } catch (error) {
    console.error("Font compilation failed:", error);
    return jsonError(
      "That font could not be built. Try drawing with fewer or shorter strokes and save again.",
      500,
    );
  }

  try {
    const font = await prisma.font.create({
      data: {
        userId,
        name: name.name,
        nameKey: name.nameKey,
        strokes: JSON.stringify(strokes.strokes),
        ttf: Buffer.from(ttf),
        glyphCount: strokes.glyphCount,
        source: "drawn",
        format: "ttf",
        letterGap,
        wordGap,
      },
      select: FONT_SELECT,
    });

    return json({ font: summarizeFont(font) }, 201);
  } catch (error) {
    console.error("Saving font failed:", error);
    return jsonError("The font was built but could not be saved. Try again.", 500);
  }
}
