import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { inspectFontFile, MAX_FONT_FILE_BYTES } from "@/lib/font-file";
import { UPLOADED_SPACING } from "@/lib/font-spacing";
import { validateFontName } from "@/lib/glyph-set";
import { json, jsonError } from "@/lib/http";
import { summarizeFont } from "@/lib/types";

/**
 * POST /api/fonts/upload — store a .ttf or .otf file from the user's device as
 * one of their fonts. The file is checked and kept as it is; the Spacer gaps
 * for an uploaded font are applied as CSS (letter spacing / word spacing).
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

export async function POST(request: Request): Promise<Response> {
  const auth = await requireUser();

  if (!auth.user) {
    return auth.response;
  }

  const userId = auth.user.id;

  let form: FormData;

  try {
    form = await request.formData();
  } catch {
    return jsonError("Invalid upload request.");
  }

  const name = validateFontName(form.get("name"));
  if (!name.ok) {
    return jsonError(name.error);
  }

  const fileEntry = form.get("file");

  if (
    typeof fileEntry !== "object" ||
    fileEntry === null ||
    typeof (fileEntry as Blob).arrayBuffer !== "function"
  ) {
    return jsonError("Choose a .ttf or .otf font file.");
  }

  const file = fileEntry as File;

  if (file.size === 0) {
    return jsonError("That font file is empty.");
  }

  if (file.size > MAX_FONT_FILE_BYTES) {
    return jsonError("That font file is larger than 5 MB. Choose a smaller file.", 413);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const inspected = inspectFontFile(bytes);

  if (!inspected.ok) {
    return jsonError(inspected.error);
  }

  const existing = await prisma.font.findFirst({
    where: { userId, nameKey: name.nameKey },
    select: { id: true },
  });

  if (existing) {
    return jsonError(
      `You already have a font named “${name.name}”. Choose a different name.`,
      409,
    );
  }

  try {
    const font = await prisma.font.create({
      data: {
        userId,
        name: name.name,
        nameKey: name.nameKey,
        strokes: "{}",
        ttf: Buffer.from(bytes),
        glyphCount: inspected.info.glyphCount,
        source: "uploaded",
        format: inspected.info.format,
        letterGap: UPLOADED_SPACING.letterGap,
        wordGap: UPLOADED_SPACING.wordGap,
      },
      select: FONT_SELECT,
    });

    return json({ font: summarizeFont(font) }, 201);
  } catch (error) {
    console.error("Saving uploaded font failed:", error);
    return jsonError("The font could not be saved. Try again.", 500);
  }
}
