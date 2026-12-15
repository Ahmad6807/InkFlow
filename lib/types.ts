import type { FontFormat, FontSource } from "./font-spacing";
import { countDrawnGlyphs, type StrokeMap } from "./glyph-set";

export type PaperStyle = "plain" | "ruled" | "grid";

export interface StoredFont {
  id: string;
  name: string;
  glyphCount: number;
  createdAt: string;
  updatedAt: string;
  fileUrl: string;
  downloadUrl: string;
  source: FontSource;
  format: FontFormat;
  letterGap: number;
  wordGap: number;
}

export interface FontDetail extends StoredFont {
  strokes: StrokeMap;
}

export interface DocumentSummary {
  id: string;
  title: string;
  snippet: string;
  fontId: string | null;
  fontName: string | null;
  fontSize: number;
  lineHeight: number;
  inkColor: string;
  paperStyle: PaperStyle;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentDetail extends DocumentSummary {
  content: string;
}

export interface FontOption {
  key: string;
  label: string;
  family: string;
  kind: "bundled" | "custom";
  id?: string;
  note?: string;
}

/** Shapes returned by the route handlers, before dates become strings. */
export interface FontRecordSummary {
  id: string;
  name: string;
  glyphCount: number;
  createdAt: Date;
  updatedAt: Date;
  source: string;
  format: string;
  letterGap: number;
  wordGap: number;
}

export function summarizeFont(font: FontRecordSummary): StoredFont {
  const version = font.updatedAt.getTime();
  return {
    id: font.id,
    name: font.name,
    glyphCount: font.glyphCount,
    createdAt: font.createdAt.toISOString(),
    updatedAt: font.updatedAt.toISOString(),
    fileUrl: `/api/fonts/${font.id}/file?v=${version}`,
    downloadUrl: `/api/fonts/${font.id}/file?v=${version}&download=1`,
    source: font.source === "uploaded" ? "uploaded" : "drawn",
    format: font.format === "otf" ? "otf" : "ttf",
    letterGap: font.letterGap,
    wordGap: font.wordGap,
  };
}

export function countStoredGlyphs(strokes: StrokeMap): number {
  return countDrawnGlyphs(strokes);
}
