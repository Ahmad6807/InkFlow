/**
 * Glyph geometry shared by the drawing canvas (browser) and the font compiler
 * (server). Nothing in this file imports opentype.js, so it is safe in the
 * client bundle.
 *
 * Everything is drawn on a 300x300 canvas. The guides give every letter the
 * same proportions, which is what makes the compiled font line up when the
 * browser uses it.
 */

export const GLYPH_CANVAS_SIZE = 300;
export const BASELINE_Y = 240;
export const X_HEIGHT_Y = 140;
export const CAP_HEIGHT_Y = 70;
export const ASCENDER_Y = 24;
export const DESCENDER_Y = 292;

export const DEFAULT_BRUSH_PX = 13;
export const MIN_BRUSH_PX = 5;
export const MAX_BRUSH_PX = 22;

export type StrokePoint = {
  x: number;
  y: number;
  /** Pen width at this point, in canvas pixels. Lets strokes swell and taper. */
  w: number;
};

export type StrokeMap = Record<string, StrokePoint[][]>;

export interface GlyphGroup {
  label: string;
  characters: string[];
}

export const MATH_SYMBOLS: string[] = [
  // Arithmetic and relations
  ..."+−×÷±∓=≠≈≡≅∼<>≤≥∝∞",
  // Powers and roots
  ..."√∛∜²³¹⁰⁻ⁿ",
  // Calculus and functions
  ..."∑∏∫∬∮∂∇∆°′″",
  // Geometry
  ..."∠⊥∥△□○",
  // Sets and logic
  ..."∈∉∋⊂⊃⊆⊇∪∩∅∧∨¬∀∃∄∴∵",
  // Arrows
  ..."→←↑↓↔⇒⇐⇔↦",
  // Fractions
  ..."½⅓⅔¼¾⅛⅜⅝⅞",
  // Other math marks and number sets
  ..."·…ℓℏℜℑℵℕℤℚℝℂ∘⌊⌋⌈⌉⟨⟩",
];

export const GREEK_LETTERS: string[] = [
  ..."αβγδεζηθικλμνξοπρσςτυφχψω",
  ..."ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ",
];

export const GLYPH_GROUPS: GlyphGroup[] = [
  { label: "Lowercase", characters: "abcdefghijklmnopqrstuvwxyz".split("") },
  { label: "Uppercase", characters: "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("") },
  { label: "Numbers", characters: "0123456789".split("") },
  {
    label: "Punctuation",
    characters: [".", ",", "!", "?", "'", '"', "-", ":", ";", "(", ")"],
  },
  { label: "Math symbols", characters: MATH_SYMBOLS },
  { label: "Greek letters", characters: GREEK_LETTERS },
];

export const GLYPH_CHARACTERS: string[] = GLYPH_GROUPS.flatMap(
  (group) => group.characters,
);

export const GLYPH_COUNT = GLYPH_CHARACTERS.length;

const GLYPH_LOOKUP = new Set(GLYPH_CHARACTERS);

export function isGlyphCharacter(value: string): boolean {
  return GLYPH_LOOKUP.has(value);
}

export function drawnCharacters(strokes: StrokeMap): string[] {
  return GLYPH_CHARACTERS.filter((character) =>
    (strokes[character] ?? []).some((stroke) => stroke.length > 0),
  );
}

export function countDrawnGlyphs(strokes: StrokeMap): number {
  return drawnCharacters(strokes).length;
}

/* -------------------------------------------------------------------------- */
/* Font name validation                                                        */
/* -------------------------------------------------------------------------- */

const FONT_NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} '._-]{0,39}$/u;

export type FontNameResult =
  | { ok: true; name: string; nameKey: string }
  | { ok: false; error: string };

export function validateFontName(raw: unknown): FontNameResult {
  if (typeof raw !== "string") {
    return { ok: false, error: "Give your font a name." };
  }

  const name = raw.trim().replace(/\s+/g, " ");

  if (name.length === 0) {
    return { ok: false, error: "Give your font a name." };
  }

  if (name.length > 40) {
    return { ok: false, error: "Font names can be at most 40 characters." };
  }

  if (!FONT_NAME_PATTERN.test(name)) {
    return {
      ok: false,
      error:
        "Use letters, numbers, spaces, apostrophes, dots, dashes or underscores, and start with a letter or number.",
    };
  }

  return { ok: true, name, nameKey: name.toLocaleLowerCase() };
}

/* -------------------------------------------------------------------------- */
/* Stroke validation                                                           */
/* -------------------------------------------------------------------------- */

const MAX_GLYPHS = 250;
const MAX_STROKES_PER_GLYPH = 120;
const MAX_POINTS_PER_STROKE = 1500;
const MAX_SERIALIZED_BYTES = 4 * 1024 * 1024;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const round = (value: number): number => Math.round(value * 10) / 10;

export type StrokesResult =
  | { ok: true; strokes: StrokeMap; glyphCount: number }
  | { ok: false; error: string };

/**
 * Parses and clamps untrusted stroke JSON. Unknown characters are dropped,
 * duplicate keys collapse (JSON objects keep the last value), and every number
 * is clamped into the canvas so a bad payload can never produce a broken font.
 */
export function sanitizeStrokes(raw: unknown): StrokesResult {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "No glyph strokes were sent." };
  }

  const entries = Object.entries(raw as Record<string, unknown>);

  if (entries.length > MAX_GLYPHS) {
    return { ok: false, error: "That font has too many glyphs." };
  }

  const strokes: StrokeMap = {};

  for (const [character, value] of entries) {
    if (!isGlyphCharacter(character) || !Array.isArray(value)) {
      continue;
    }

    const glyphStrokes: StrokePoint[][] = [];

    for (const rawStroke of value.slice(0, MAX_STROKES_PER_GLYPH)) {
      if (!Array.isArray(rawStroke)) {
        continue;
      }

      const points: StrokePoint[] = [];

      for (const rawPoint of rawStroke.slice(0, MAX_POINTS_PER_STROKE)) {
        if (rawPoint === null || typeof rawPoint !== "object") {
          continue;
        }

        const candidate = rawPoint as { x?: unknown; y?: unknown; w?: unknown };
        const x = Number(candidate.x);
        const y = Number(candidate.y);

        if (!Number.isFinite(x) || !Number.isFinite(y)) {
          continue;
        }

        const rawWidth = Number(candidate.w);
        const width = Number.isFinite(rawWidth) ? rawWidth : DEFAULT_BRUSH_PX;

        points.push({
          x: round(clamp(x, 0, GLYPH_CANVAS_SIZE)),
          y: round(clamp(y, 0, GLYPH_CANVAS_SIZE)),
          w: round(clamp(width, MIN_BRUSH_PX, MAX_BRUSH_PX)),
        });
      }

      if (points.length > 0) {
        glyphStrokes.push(points);
      }
    }

    if (glyphStrokes.length > 0) {
      strokes[character] = glyphStrokes;
    }
  }

  const glyphCount = countDrawnGlyphs(strokes);

  if (glyphCount === 0) {
    return {
      ok: false,
      error: "Draw at least one character before creating the font.",
    };
  }

  if (JSON.stringify(strokes).length > MAX_SERIALIZED_BYTES) {
    return {
      ok: false,
      error: "Those strokes are too large. Try drawing with fewer strokes.",
    };
  }

  return { ok: true, strokes, glyphCount };
}

/** Used by the UI to count progress without duplicating the rules. */
export function tagStrokesAsDrawn(strokes: StrokeMap): string[] {
  return drawnCharacters(strokes);
}
