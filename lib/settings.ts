import type { PaperStyle } from "./types";

export const DEFAULT_SETTINGS = {
  fontSize: 22,
  lineHeight: 1.7,
  inkColor: "#22304a",
  paperStyle: "ruled" as PaperStyle,
};

export const FONT_SIZE_RANGE = { min: 12, max: 44 };
export const LINE_HEIGHT_RANGE = { min: 1.2, max: 2.4 };

export const INK_COLORS = [
  { label: "Ink blue", value: "#22304a" },
  { label: "Black", value: "#1b1a17" },
  { label: "Navy", value: "#1e3a6e" },
  { label: "Sepia", value: "#5a3a22" },
  { label: "Forest", value: "#2f4a34" },
  { label: "Plum", value: "#5b2a46" },
];

export const PAPER_STYLES: { value: PaperStyle; label: string }[] = [
  { value: "plain", label: "Plain" },
  { value: "ruled", label: "Ruled" },
  { value: "grid", label: "Grid" },
];

export const PAPER_COLOR = "#fdfbf3";

// Rich pages can embed images as data URLs, so the save limit is generous.
export const MAX_DOCUMENT_LENGTH = 4_000_000;

export function isPaperStyle(value: unknown): value is PaperStyle {
  return value === "plain" || value === "ruled" || value === "grid";
}
