import { hasRichContent, htmlToPlainText } from "./rich-text";
import {
  DEFAULT_SETTINGS,
  FONT_SIZE_RANGE,
  LINE_HEIGHT_RANGE,
  MAX_DOCUMENT_LENGTH,
  isPaperStyle,
} from "./settings";
import type { PaperStyle } from "./types";

export interface DocumentPayload {
  title: string;
  content: string;
  fontId: string | null;
  fontName: string | null;
  fontSize: number;
  lineHeight: number;
  inkColor: string;
  paperStyle: PaperStyle;
}

export type PayloadResult =
  | { ok: true; value: DocumentPayload }
  | { ok: false; error: string };

function titleFromContent(content: string): string {
  const firstLine = htmlToPlainText(content)
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length > 0);

  return firstLine ? firstLine.slice(0, 70) : "Untitled page";
}

/**
 * Validates a rich-text document body for both POST and PUT. `content` is the
 * TipTap HTML string; the empty check ignores markup so an empty editor cannot
 * be saved, while an image-only or table-only page is still valid.
 */
export function parseDocumentPayload(raw: unknown): PayloadResult {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Invalid request body." };
  }

  const body = raw as Record<string, unknown>;

  if (typeof body.content !== "string") {
    return { ok: false, error: "Page content is required." };
  }

  const content = body.content.replace(/\r\n/g, "\n");

  if (!hasRichContent(content)) {
    return { ok: false, error: "Write something before saving the page." };
  }

  if (content.length > MAX_DOCUMENT_LENGTH) {
    return {
      ok: false,
      error: `That page is too large to save (limit ${MAX_DOCUMENT_LENGTH.toLocaleString()} characters including embedded images).`,
    };
  }

  const rawTitle = typeof body.title === "string" ? body.title.trim() : "";
  const title = (rawTitle || titleFromContent(content)).slice(0, 120);

  const rawFontSize = Number(body.fontSize);
  const fontSize = Number.isFinite(rawFontSize)
    ? Math.round(rawFontSize)
    : DEFAULT_SETTINGS.fontSize;

  if (fontSize < FONT_SIZE_RANGE.min || fontSize > FONT_SIZE_RANGE.max) {
    return {
      ok: false,
      error: `Font size must be between ${FONT_SIZE_RANGE.min} and ${FONT_SIZE_RANGE.max}px.`,
    };
  }

  const rawLineHeight = Number(body.lineHeight);
  const lineHeight = Number.isFinite(rawLineHeight)
    ? Math.round(rawLineHeight * 100) / 100
    : DEFAULT_SETTINGS.lineHeight;

  if (lineHeight < LINE_HEIGHT_RANGE.min || lineHeight > LINE_HEIGHT_RANGE.max) {
    return {
      ok: false,
      error: `Line height must be between ${LINE_HEIGHT_RANGE.min} and ${LINE_HEIGHT_RANGE.max}.`,
    };
  }

  const inkColor =
    typeof body.inkColor === "string" ? body.inkColor.trim() : DEFAULT_SETTINGS.inkColor;

  if (!/^#[0-9a-fA-F]{6}$/.test(inkColor)) {
    return { ok: false, error: "Ink colour must be a hex value such as #22304a." };
  }

  const paperStyle = body.paperStyle;

  if (!isPaperStyle(paperStyle)) {
    return { ok: false, error: "Paper style must be plain, ruled or grid." };
  }

  const fontId =
    typeof body.fontId === "string" && body.fontId.trim().length > 0
      ? body.fontId.trim()
      : null;

  const fontName =
    typeof body.fontName === "string" && body.fontName.trim().length > 0
      ? body.fontName.trim().slice(0, 80)
      : null;

  return {
    ok: true,
    value: {
      title,
      content,
      fontId,
      fontName,
      fontSize,
      lineHeight,
      inkColor: inkColor.toLowerCase(),
      paperStyle,
    },
  };
}
