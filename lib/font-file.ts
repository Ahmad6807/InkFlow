import type { FontFormat } from "./font-spacing";

/**
 * Checks a font file the user uploaded. Only the sfnt table directory is read:
 * that is enough to reject anything that is not a TrueType (.ttf) or OpenType
 * (.otf) font, and to count the glyphs in its `maxp` table. Works the same for
 * TrueType outlines and OpenType CFF outlines, with no font library needed.
 */

export const MAX_FONT_FILE_BYTES = 5 * 1024 * 1024;

export interface FontFileInfo {
  format: FontFormat;
  glyphCount: number;
}

export type FontFileResult =
  | { ok: true; info: FontFileInfo }
  | { ok: false; error: string };

const DAMAGED = "That font file is damaged or incomplete.";

export function inspectFontFile(bytes: Uint8Array): FontFileResult {
  if (bytes.byteLength < 12) {
    return { ok: false, error: "That file is too small to be a font." };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint32(0, false);

  let format: FontFormat;

  if (version === 0x00010000 || version === 0x74727565) {
    format = "ttf";
  } else if (version === 0x4f54544f) {
    format = "otf";
  } else {
    return {
      ok: false,
      error: "That file is not a TrueType (.ttf) or OpenType (.otf) font.",
    };
  }

  const tableCount = view.getUint16(4, false);

  if (tableCount === 0 || tableCount > 64) {
    return { ok: false, error: DAMAGED };
  }

  if (bytes.byteLength < 12 + tableCount * 16) {
    return { ok: false, error: DAMAGED };
  }

  let glyphCount = 0;
  let hasCmap = false;
  let hasHead = false;

  for (let index = 0; index < tableCount; index += 1) {
    const record = 12 + index * 16;
    const tag = String.fromCharCode(
      bytes[record],
      bytes[record + 1],
      bytes[record + 2],
      bytes[record + 3],
    );
    const offset = view.getUint32(record + 8, false);
    const length = view.getUint32(record + 12, false);

    if (offset + length > bytes.byteLength) {
      return { ok: false, error: DAMAGED };
    }

    if (tag === "maxp" && length >= 6) {
      glyphCount = view.getUint16(offset + 4, false);
    } else if (tag === "cmap") {
      hasCmap = true;
    } else if (tag === "head") {
      hasHead = true;
    }
  }

  if (!hasCmap || !hasHead) {
    return { ok: false, error: DAMAGED };
  }

  if (glyphCount < 2) {
    return { ok: false, error: "That font file has no letters to use." };
  }

  return { ok: true, info: { format, glyphCount } };
}
