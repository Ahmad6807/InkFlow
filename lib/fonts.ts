import type { StoredFont } from "./types";

export interface BundledFont {
  id: string;
  name: string;
  family: string;
  note: string;
}

/**
 * These files are self-hosted in /public/fonts and declared with @font-face in
 * app/globals.css. Nothing is fetched from Google at runtime, so the app works
 * offline (and in a locked-down network).
 */
export const BUNDLED_FONTS: BundledFont[] = [
  { id: "caveat", name: "Caveat", family: "Caveat", note: "Flowing and friendly" },
  { id: "kalam", name: "Kalam", family: "Kalam", note: "Warm and rounded" },
  {
    id: "patrick-hand",
    name: "Patrick Hand",
    family: "Patrick Hand",
    note: "Neat print",
  },
];

export const DEFAULT_FONT_KEY = `bundled:${BUNDLED_FONTS[0].id}`;

/** The <style> element that holds @font-face rules for user-created fonts. */
export const CUSTOM_FONT_STYLE_ID = "mj-custom-font-faces";

const fontDataUrls = new Map<string, string>();

export function customFamilyName(font: StoredFont): string {
  // A version suffix means an edited font gets a brand-new CSS family, so the
  // browser never keeps showing the previous outlines from its font cache.
  const version = new Date(font.updatedAt).getTime();
  return `mjfont-${font.id.replace(/[^a-zA-Z0-9]/g, "")}-${version}`;
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("The font file could not be read."));
    reader.readAsDataURL(blob);
  });
}

/**
 * Rebuilds one stylesheet for all user fonts. The binary is embedded as a data
 * URL rather than linked from the API, which means the font also renders when
 * the page is rasterised for PNG export (html2canvas clones the document).
 */
function rewriteFontStyle(): void {
  let style = document.getElementById(CUSTOM_FONT_STYLE_ID) as HTMLStyleElement | null;

  if (!style) {
    style = document.createElement("style");
    style.id = CUSTOM_FONT_STYLE_ID;
    document.head.appendChild(style);
  }

  style.textContent = [...fontDataUrls.entries()]
    .map(
      ([family, url]) =>
        `@font-face{font-family:"${family}";src:url("${url}") format("truetype");font-display:swap;}`,
    )
    .join("\n");
}

/**
 * Downloads a stored TTF once and registers it as a CSS font family.
 * Returns the family name the editor/preview should use.
 */
export async function registerFontFace(font: StoredFont): Promise<string> {
  const family = customFamilyName(font);

  if (!fontDataUrls.has(family)) {
    const response = await fetch(font.fileUrl, { cache: "no-store" });

    if (!response.ok) {
      throw new Error(`The font “${font.name}” could not be downloaded.`);
    }

    fontDataUrls.set(family, await readAsDataUrl(await response.blob()));
    rewriteFontStyle();
  }

  try {
    await document.fonts.load(`22px "${family}"`);
  } catch {
    // The CSS fallback still renders; the caller reports load failures.
  }

  return family;
}

/** Registers every saved font, collecting the ones that could not load. */
export async function installCustomFontFaces(fonts: StoredFont[]): Promise<{
  families: Record<string, string>;
  failed: number;
}> {
  const families: Record<string, string> = {};
  let failed = 0;

  for (const font of fonts) {
    try {
      families[font.id] = await registerFontFace(font);
    } catch {
      failed += 1;
    }
  }

  return { families, failed };
}

/** CSS `font-family` value for a family name returned by the helpers above. */
export function cssFontFamily(family: string): string {
  return `"${family.replace(/"/g, "")}", "Caveat", cursive`;
}
