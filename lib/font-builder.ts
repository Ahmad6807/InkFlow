import * as opentype from "opentype.js";

import {
  DRAWN_SPACING,
  MIN_SPACE_ADVANCE_UNITS,
  clampLetterGap,
  clampWordGap,
} from "./font-spacing";
import {
  BASELINE_Y,
  type StrokeMap,
  type StrokePoint,
} from "./glyph-set";

/**
 * Server-side TrueType compiler.
 *
 * The user draws with a pen on a 300x300 canvas. A font has no concept of a
 * "stroke" — outlines are filled shapes — so every stroke polyline is expanded
 * into a closed contour:
 *
 *   1. Chaikin smoothing removes the polygonal look of raw pointer samples.
 *   2. Each point is pushed left/right along the local normal by half the pen
 *      width, producing a variable-width ribbon.
 *   3. Round caps (circles) at the ends make the ribbon look like a pen tip.
 *   4. Coordinates are scaled into font units (4 units per canvas pixel) with
 *      the baseline at 0, so all letters share one baseline.
 *   5. Every glyph is shifted so its ink starts at the left edge of the glyph,
 *      and its advance width is the ink width plus the Spacer letter gap. Where
 *      the letter was drawn on the canvas no longer pushes the next letter
 *      away, so a word reads as a word.
 *
 * Contours are all wound the same way, so overlapping strokes fill instead of
 * punching holes (TrueType uses the non-zero winding rule).
 */

const UNITS_PER_PX = 4;
const UNITS_PER_EM = 1000;
const ASCENDER = 880;
const DESCENDER = -220;
const MIN_ADVANCE = 80;
const MAX_ADVANCE = 1400;
const MAX_SPACE_ADVANCE = 1200;
/** Space kept at the left and right edge of every glyph, in font units. */
const SIDE_BEARING = 20;

export interface CompileOptions {
  /** Spacer letter gap, in em. Negative closes the gap between letters. */
  letterGap?: number;
  /** Spacer word gap, in em. Sets the advance of the space character. */
  wordGap?: number;
}

type UnitPoint = { x: number; y: number; w: number };

function toUnits(point: StrokePoint): UnitPoint {
  return {
    x: point.x * UNITS_PER_PX,
    y: (BASELINE_Y - point.y) * UNITS_PER_PX,
    w: point.w * UNITS_PER_PX,
  };
}

/**
 * Re-samples a polyline at an even spacing. Dense pointer captures can have
 * thousands of samples; this keeps the compiled outlines (and the TTF) small
 * without visibly changing the curve at handwriting sizes.
 */
function resample(points: StrokePoint[], spacing = 2.5, maxPoints = 700): StrokePoint[] {
  if (points.length < 2) {
    return points;
  }

  const lengths: number[] = [0];
  let total = 0;

  for (let index = 1; index < points.length; index += 1) {
    total += Math.hypot(
      points[index].x - points[index - 1].x,
      points[index].y - points[index - 1].y,
    );
    lengths.push(total);
  }

  if (total < spacing * 2) {
    return [points[0], points[points.length - 1]];
  }

  const count = Math.min(maxPoints, Math.max(2, Math.ceil(total / spacing)));
  const result: StrokePoint[] = [];
  let segment = 1;

  for (let step = 0; step <= count; step += 1) {
    const target = (total * step) / count;

    while (segment < lengths.length - 1 && lengths[segment] < target) {
      segment += 1;
    }

    const previous = points[segment - 1];
    const next = points[segment];
    const startLength = lengths[segment - 1];
    const endLength = lengths[segment];
    const ratio =
      endLength === startLength ? 0 : (target - startLength) / (endLength - startLength);

    result.push({
      x: previous.x + (next.x - previous.x) * ratio,
      y: previous.y + (next.y - previous.y) * ratio,
      w: previous.w + (next.w - previous.w) * ratio,
    });
  }

  return result;
}

/** Corner-cutting subdivision: turns sampled points into a smooth curve. */
function smooth(points: StrokePoint[], iterations = 2): StrokePoint[] {
  if (points.length < 3) {
    return points;
  }

  let current = points;

  for (let pass = 0; pass < iterations; pass += 1) {
    const next: StrokePoint[] = [current[0]];

    for (let index = 0; index < current.length - 1; index += 1) {
      const a = current[index];
      const b = current[index + 1];

      next.push({
        x: a.x * 0.75 + b.x * 0.25,
        y: a.y * 0.75 + b.y * 0.25,
        w: a.w * 0.75 + b.w * 0.25,
      });
      next.push({
        x: a.x * 0.25 + b.x * 0.75,
        y: a.y * 0.25 + b.y * 0.75,
        w: a.w * 0.25 + b.w * 0.75,
      });
    }

    next.push(current[current.length - 1]);
    current = next;
  }

  return current;
}

function signedArea(points: UnitPoint[]): number {
  let area = 0;

  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    area += current.x * next.y - next.x * current.y;
  }

  return area / 2;
}

/** Adds a contour, normalised to positive (counter-clockwise) winding. */
function addContour(path: opentype.Path, points: UnitPoint[]): void {
  if (points.length < 3) {
    return;
  }

  const ordered = signedArea(points) < 0 ? [...points].reverse() : points;

  path.moveTo(ordered[0].x, ordered[0].y);

  for (let index = 1; index < ordered.length; index += 1) {
    path.lineTo(ordered[index].x, ordered[index].y);
  }

  path.close();
}

function addCircle(path: opentype.Path, centre: UnitPoint, radius: number): void {
  if (radius <= 0) {
    return;
  }

  const segments = 14;
  const points: UnitPoint[] = [];

  for (let index = 0; index < segments; index += 1) {
    const angle = (index / segments) * Math.PI * 2;
    points.push({
      x: centre.x + Math.cos(angle) * radius,
      y: centre.y + Math.sin(angle) * radius,
      w: 0,
    });
  }

  addContour(path, points);
}

function strokeToContours(stroke: StrokePoint[]): {
  contours: UnitPoint[][];
  minX: number;
  maxX: number;
} {
  const smoothed = resample(smooth(stroke)).map(toUnits);
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;

  for (const point of smoothed) {
    minX = Math.min(minX, point.x - point.w / 2);
    maxX = Math.max(maxX, point.x + point.w / 2);
  }

  if (smoothed.length === 1) {
    const radius = smoothed[0].w / 2;
    return {
      contours: [circlePoints(smoothed[0], radius)],
      minX: smoothed[0].x - radius,
      maxX: smoothed[0].x + radius,
    };
  }

  const left: UnitPoint[] = [];
  const right: UnitPoint[] = [];

  for (let index = 0; index < smoothed.length; index += 1) {
    const previous = smoothed[Math.max(0, index - 1)];
    const next = smoothed[Math.min(smoothed.length - 1, index + 1)];

    let dx = next.x - previous.x;
    let dy = next.y - previous.y;
    const length = Math.hypot(dx, dy) || 1;
    dx /= length;
    dy /= length;

    // Normal to the direction of travel, in font coordinates (y points up).
    const nx = -dy;
    const ny = dx;
    const half = smoothed[index].w / 2;

    left.push({ x: smoothed[index].x + nx * half, y: smoothed[index].y + ny * half, w: 0 });
    right.push({ x: smoothed[index].x - nx * half, y: smoothed[index].y - ny * half, w: 0 });
  }

  const ribbon = [...left, ...right.reverse()];
  const contours: UnitPoint[][] = [ribbon];

  // Round caps at both ends (a single tap glyph is just one circle).
  contours.push(circlePoints(smoothed[0], smoothed[0].w / 2));
  contours.push(
    circlePoints(smoothed[smoothed.length - 1], smoothed[smoothed.length - 1].w / 2),
  );

  return { contours, minX, maxX };
}

function circlePoints(centre: UnitPoint, radius: number): UnitPoint[] {
  const segments = 14;
  const points: UnitPoint[] = [];

  for (let index = 0; index < segments; index += 1) {
    const angle = (index / segments) * Math.PI * 2;
    points.push({
      x: centre.x + Math.cos(angle) * radius,
      y: centre.y + Math.sin(angle) * radius,
      w: 0,
    });
  }

  return points;
}

function glyphName(character: string): string {
  const code = character.codePointAt(0) ?? 63;
  return `uni${code.toString(16).toUpperCase().padStart(4, "0")}`;
}

/**
 * Compiles strokes into a TrueType/OpenType binary.
 * Throws a plain `Error` with a user-readable message when nothing usable is
 * present, so the API route can return a clear 400.
 */
export function compileFont(
  familyName: string,
  strokes: StrokeMap,
  options: CompileOptions = {},
): Uint8Array {
  const letterGap = clampLetterGap(options.letterGap, DRAWN_SPACING.letterGap);
  const wordGap = clampWordGap(options.wordGap, DRAWN_SPACING.wordGap);
  const letterGapUnits = Math.round(letterGap * UNITS_PER_EM);
  // The space never closes: a drawn font keeps a minimum word gap.
  const spaceAdvance = Math.min(
    MAX_SPACE_ADVANCE,
    Math.max(
      MIN_SPACE_ADVANCE_UNITS,
      Math.round(wordGap * UNITS_PER_EM),
    ),
  );

  const glyphs: opentype.Glyph[] = [
    new opentype.Glyph({
      name: ".notdef",
      unicode: 0,
      advanceWidth: 500,
      path: new opentype.Path(),
    }),
    new opentype.Glyph({
      name: "space",
      unicode: 32,
      advanceWidth: spaceAdvance,
      path: new opentype.Path(),
    }),
  ];

  let compiled = 0;

  for (const [character, strokeList] of Object.entries(strokes)) {
    if (!strokeList.some((stroke) => stroke.length > 0)) {
      continue;
    }

    const path = new opentype.Path();
    const contours: UnitPoint[][] = [];
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;

    for (const stroke of strokeList) {
      const result = strokeToContours(stroke);

      contours.push(...result.contours);
      minX = Math.min(minX, result.minX);
      maxX = Math.max(maxX, result.maxX);
    }

    // Put the left edge of the ink at the start of the glyph, so the advance
    // width depends on how wide the letter is, not on where it was drawn.
    const shift = SIDE_BEARING - minX;

    for (const contour of contours) {
      addContour(
        path,
        contour.map((point) => ({ x: point.x + shift, y: point.y, w: point.w })),
      );
    }

    const inkWidth = maxX - minX;
    const advanceWidth = Math.round(
      Math.min(
        MAX_ADVANCE,
        Math.max(MIN_ADVANCE, inkWidth + SIDE_BEARING * 2 + letterGapUnits),
      ),
    );

    glyphs.push(
      new opentype.Glyph({
        name: glyphName(character),
        unicode: character.codePointAt(0) ?? 63,
        advanceWidth,
        path,
      }),
    );

    compiled += 1;
  }

  if (compiled === 0) {
    throw new Error("No glyphs were drawn, so there is no font to build.");
  }

  const font = new opentype.Font({
    familyName,
    styleName: "Regular",
    unitsPerEm: UNITS_PER_EM,
    ascender: ASCENDER,
    descender: DESCENDER,
    glyphs,
  });

  return new Uint8Array(font.toArrayBuffer());
}
