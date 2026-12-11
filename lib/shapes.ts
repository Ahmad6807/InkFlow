/**
 * Shapes that live on the page like Word shapes: they float above the text,
 * can be dragged and resized, and keep their own fill and outline.
 *
 * The saved HTML keeps every position in per-page percentages, so the editor
 * and the preview can draw the same shape at different page sizes.
 */

export type ShapeKind =
  | "rectangle"
  | "rounded"
  | "ellipse"
  | "triangle"
  | "diamond"
  | "star"
  | "line"
  | "arrow";

export const SHAPE_LIBRARY: { kind: ShapeKind; label: string }[] = [
  { kind: "line", label: "Line" },
  { kind: "arrow", label: "Arrow" },
  { kind: "rectangle", label: "Rectangle" },
  { kind: "rounded", label: "Rounded box" },
  { kind: "ellipse", label: "Oval" },
  { kind: "triangle", label: "Triangle" },
  { kind: "diamond", label: "Diamond" },
  { kind: "star", label: "Star" },
];

export const SHAPE_DEFAULTS = {
  x: 12,
  y: 14,
  w: 34,
  h: 18,
  page: 0,
  fill: "#ffffff",
  stroke: "#121211",
  strokeWidth: 2,
};

const THIN_SHAPES: ShapeKind[] = ["line", "arrow"];

export function defaultSizeFor(kind: ShapeKind): { w: number; h: number } {
  return THIN_SHAPES.includes(kind)
    ? { w: 40, h: 6 }
    : { w: 34, h: 18 };
}

export function isShapeKind(value: unknown): value is ShapeKind {
  return SHAPE_LIBRARY.some((entry) => entry.kind === value);
}

export interface ShapeLook {
  kind: ShapeKind;
  fill: string;
  stroke: string;
  strokeWidth: number;
}

export interface ShapeBox {
  x: number;
  y: number;
  w: number;
  h: number;
  page: number;
}

export interface PageShape extends ShapeBox, Omit<ShapeLook, "kind"> {
  kind: ShapeKind;
  text: string;
}

function shapeArt(look: ShapeLook): string {
  const sw = Math.max(1, Math.min(12, look.strokeWidth));
  const fill = look.fill && look.fill !== "none" ? look.fill : "none";
  const paint = `fill="${fill}" stroke="${look.stroke}" stroke-width="${sw}" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"`;

  switch (look.kind) {
    case "line":
      return `<line x1="2" y1="50" x2="98" y2="50" ${paint} />`;
    case "arrow":
      return `<line x1="2" y1="50" x2="88" y2="50" ${paint} /><polygon points="98,50 84,41 84,59" fill="${look.stroke}" stroke="none" />`;
    case "ellipse":
      return `<ellipse cx="50" cy="50" rx="48" ry="48" ${paint} />`;
    case "rounded":
      return `<rect x="2" y="2" width="96" height="96" rx="9" ry="9" ${paint} />`;
    case "triangle":
      return `<polygon points="50,3 97,97 3,97" ${paint} />`;
    case "diamond":
      return `<polygon points="50,3 97,50 50,97 3,50" ${paint} />`;
    case "star":
      return `<polygon points="50,2 62,36 98,36 69,58 80,96 50,73 20,96 31,58 2,36 38,36" ${paint} />`;
    default:
      return `<rect x="2" y="2" width="96" height="96" ${paint} />`;
  }
}

/** Markup for one shape. The SVG stretches to the shape box. */
export function shapeSvgMarkup(look: ShapeLook): string {
  return `<svg class="shape-art" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${shapeArt(look)}</svg>`;
}

function toNumber(value: string | null | undefined, fallback: number): number {
  const parsed = Number.parseFloat(String(value ?? ""));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Reads a shape back from saved HTML. Every value is clamped to the page. */
export function parseShape(element: HTMLElement): PageShape {
  const kind = element.getAttribute("data-doc-shape");

  return {
    kind: isShapeKind(kind) ? kind : "rectangle",
    x: clamp(toNumber(element.getAttribute("data-x"), SHAPE_DEFAULTS.x), -20, 100),
    y: clamp(toNumber(element.getAttribute("data-y"), SHAPE_DEFAULTS.y), -20, 100),
    w: clamp(toNumber(element.getAttribute("data-w"), SHAPE_DEFAULTS.w), 2, 100),
    h: clamp(toNumber(element.getAttribute("data-h"), SHAPE_DEFAULTS.h), 1, 100),
    page: Math.max(0, Math.round(toNumber(element.getAttribute("data-page"), 0))),
    fill: element.getAttribute("data-fill") ?? SHAPE_DEFAULTS.fill,
    stroke: element.getAttribute("data-stroke") ?? SHAPE_DEFAULTS.stroke,
    strokeWidth: toNumber(
      element.getAttribute("data-stroke-width"),
      SHAPE_DEFAULTS.strokeWidth,
    ),
    text: element.innerHTML,
  };
}

/**
 * Takes the floating shapes out of the saved HTML so the text can be split
 * into pages. Shapes are drawn on their own page afterwards.
 */
export function extractShapes(html: string): {
  html: string;
  shapes: PageShape[];
} {
  if (typeof document === "undefined" || !html.includes("data-doc-shape")) {
    return { html, shapes: [] };
  }

  const host = document.createElement("div");
  host.innerHTML = html;

  const shapes: PageShape[] = [];
  host.querySelectorAll<HTMLElement>("[data-doc-shape]").forEach((element) => {
    shapes.push(parseShape(element));
    element.remove();
  });

  return { html: host.innerHTML, shapes };
}
