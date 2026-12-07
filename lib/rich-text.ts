/**
 * Small, dependency-free helpers for the HTML content produced by the editor.
 * They are safe on the server (no DOM access) so save validation and list
 * snippets use exactly the same rules as the UI.
 */

const BLOCK_END = /<\/(p|div|h[1-6]|li|tr|blockquote|pre|table)>/gi;
const BR = /<br\s*\/?>/gi;

const ENTITIES: Record<string, string> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
};

export function htmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(BR, "\n")
    .replace(BLOCK_END, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, (entity) => ENTITIES[entity.toLowerCase()] ?? " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

/** True when the page has readable text or any visual object to keep. */
export function hasRichContent(html: string): boolean {
  if (typeof html !== "string" || html.trim().length === 0) {
    return false;
  }

  if (htmlToPlainText(html).length > 0) {
    return true;
  }

  return /<(img|table|hr)\b|data-doc-shape/i.test(html);
}

export function titleFromHtml(html: string, fallback = "Untitled page"): string {
  const text = htmlToPlainText(html);
  const firstLine = text
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length > 0);

  return firstLine ? firstLine.slice(0, 70) : fallback;
}

export function contentSnippet(html: string, length = 160): string {
  return htmlToPlainText(html).replace(/\s+/g, " ").slice(0, length);
}
