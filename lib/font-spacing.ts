/**
 * Spacer settings shared by the font workshop, the studio sliders, the TTF
 * compiler and the API. Gaps are in em (1 em = the font size), so the same
 * number works at every font size.
 *
 * Drawn fonts: the gaps are baked into the compiled font (advance widths).
 * Uploaded fonts: the gaps are applied as CSS letter-spacing / word-spacing.
 */

export type FontSource = "drawn" | "uploaded";
export type FontFormat = "ttf" | "otf";

export interface FontSpacing {
  letterGap: number;
  wordGap: number;
}

/** Tight default for a drawn font: letters sit together like handwriting. */
export const DRAWN_SPACING: FontSpacing = { letterGap: 0.03, wordGap: 0.26 };

/** Uploaded fonts start with their own built-in spacing. */
export const UPLOADED_SPACING: FontSpacing = { letterGap: 0, wordGap: 0 };

export const LETTER_GAP_RANGE = { min: -0.1, max: 0.5, step: 0.01 };
export const WORD_GAP_RANGE = { min: 0, max: 1.2, step: 0.02 };

/** Drawn fonts never allow a space narrower than this (font units, 1000 = 1em). */
export const MIN_SPACE_ADVANCE_UNITS = 120;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function clampLetterGap(raw: unknown, fallback: number): number {
  const value = Number(raw);

  if (!Number.isFinite(value)) {
    return fallback;
  }

  return round2(clamp(value, LETTER_GAP_RANGE.min, LETTER_GAP_RANGE.max));
}

export function clampWordGap(raw: unknown, fallback: number): number {
  const value = Number(raw);

  if (!Number.isFinite(value)) {
    return fallback;
  }

  return round2(clamp(value, WORD_GAP_RANGE.min, WORD_GAP_RANGE.max));
}

export function defaultSpacingFor(source: FontSource): FontSpacing {
  return source === "uploaded" ? UPLOADED_SPACING : DRAWN_SPACING;
}
