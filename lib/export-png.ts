import { CUSTOM_FONT_STYLE_ID } from "./fonts";
import { PAPER_COLOR } from "./settings";

const MAX_EXPORT_PIXELS = 24_000_000;
const MAX_EXPORT_DIMENSION = 16_000;

function safeFileName(title: string): string {
  const cleaned = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

  return `${cleaned || "handwriting"}.png`;
}

function toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("The image could not be created. Try again."));
      }
    }, "image/png");
  });
}

/** The rendered sheets of the preview. Falls back to the element itself. */
export function paperPageElements(root: HTMLElement): HTMLElement[] {
  const pages = Array.from(
    root.querySelectorAll<HTMLElement>("[data-paper-page]"),
  );

  return pages.length > 0 ? pages : [root];
}

/**
 * Captures the live DOM page with html2canvas so the result matches what the
 * user sees, including tables, images, custom fonts and shapes. The export
 * scale is reduced only for pages large enough to hit browser canvas limits.
 */
export async function capturePaperCanvas(
  element: HTMLElement,
): Promise<HTMLCanvasElement> {
  if (!element) {
    throw new Error("The page is not ready to export yet.");
  }

  await document.fonts.ready;

  const { default: html2canvas } = await import("html2canvas");

  // The preview may be scaled down to fit its panel. Capture a clone at the
  // page's natural size instead, so the export keeps the exact page geometry
  // and stays sharp. The sheet carries its own font, colour and padding, so the
  // clone looks the same on its own.
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText =
    "position:fixed;top:0;left:-20000px;z-index:-1;pointer-events:none;color-scheme:light;";
  const clone = element.cloneNode(true) as HTMLElement;
  clone.style.transform = "none";
  // The live sheet is sized by its parent (w-full), so give the clone the exact
  // page width it has in the preview.
  clone.style.width = `${element.offsetWidth}px`;
  clone.style.boxSizing = "border-box";
  clone.style.margin = "0";
  clone.style.colorScheme = "light";
  host.append(clone);
  document.body.append(host);

  const width = clone.offsetWidth;
  const height = clone.offsetHeight;

  if (!width || !height) {
    host.remove();
    throw new Error("The page is empty, so there is nothing to export.");
  }

  const scale = Math.max(
    0.4,
    Math.min(
      2,
      MAX_EXPORT_DIMENSION / Math.max(width, height),
      Math.sqrt(MAX_EXPORT_PIXELS / (width * height)),
    ),
  );

  try {
    return await html2canvas(clone, {
      backgroundColor: PAPER_COLOR,
      scale,
      useCORS: true,
      logging: false,
      onclone: (clonedDocument: Document) => {
        // User fonts live in a <style> injected at runtime; html2canvas builds
        // a detached document, so copy the @font-face rules across explicitly.
        const source = document.getElementById(CUSTOM_FONT_STYLE_ID);

        if (!source?.textContent) {
          return;
        }

        const style = clonedDocument.createElement("style");
        style.id = CUSTOM_FONT_STYLE_ID;
        style.textContent = source.textContent;
        clonedDocument.head.append(style);
      },
    });
  } finally {
    host.remove();
  }
}

/** Captures every sheet and stacks them into one tall image, with no gaps. */
export async function captureDocumentCanvas(
  root: HTMLElement,
): Promise<HTMLCanvasElement> {
  const pages = paperPageElements(root);

  if (pages.length === 1) {
    return capturePaperCanvas(pages[0]);
  }

  const captures: HTMLCanvasElement[] = [];

  for (const page of pages) {
    captures.push(await capturePaperCanvas(page));
  }

  const width = Math.max(...captures.map((canvas) => canvas.width));
  const height = captures.reduce((sum, canvas) => sum + canvas.height, 0);
  const combined = document.createElement("canvas");
  combined.width = width;
  combined.height = height;

  const context = combined.getContext("2d");

  if (!context) {
    throw new Error("The image could not be created.");
  }

  context.fillStyle = PAPER_COLOR;
  context.fillRect(0, 0, width, height);

  let offset = 0;

  for (const canvas of captures) {
    context.drawImage(canvas, 0, offset);
    offset += canvas.height;
  }

  return combined;
}

/** Downloads the rendered sheets as one PNG. */
export async function downloadPaperPng(
  element: HTMLElement,
  title: string,
): Promise<void> {
  const canvas = await captureDocumentCanvas(element);
  const blob = await toBlob(canvas);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = safeFileName(title);
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();

  // Give the browser a moment to start the download before revoking.
  window.setTimeout(() => URL.revokeObjectURL(url), 4_000);
}
