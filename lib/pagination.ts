/**
 * Splits the page HTML into A4 sheets the way Word does it.
 *
 * The saved HTML is measured in a hidden copy at the exact width of the paper's
 * text area. Blocks are added to a sheet until it is full; a paragraph that
 * would run past the bottom edge is cut at a word and the rest continues on the
 * next sheet. The result is one HTML string per sheet, so the preview, the PNG
 * and the PDF all show the same pages.
 */

export interface PageMetrics {
  width: number;
  padding: number;
  pageHeight: number;
  contentWidth: number;
  contentHeight: number;
}

export interface PageTextStyle {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  color: string;
}

export function pageMetrics(width: number): PageMetrics {
  const padding = Math.max(28, Math.round(width * 0.07));
  const pageHeight = Math.round(width * 1.414);

  return {
    width,
    padding,
    pageHeight,
    contentWidth: width - padding * 2,
    contentHeight: pageHeight - (padding + 10) * 2,
  };
}

const SPLITTABLE = new Set([
  "P",
  "H1",
  "H2",
  "H3",
  "H4",
  "BLOCKQUOTE",
  "PRE",
]);

function textNodesOf(root: HTMLElement): Text[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let current = walker.nextNode();

  while (current) {
    nodes.push(current as Text);
    current = walker.nextNode();
  }

  return nodes;
}

function pointAt(
  nodes: Text[],
  flat: number,
): { node: Text; offset: number } {
  let remaining = flat;

  for (const node of nodes) {
    const length = node.nodeValue?.length ?? 0;

    if (remaining <= length) {
      return { node, offset: remaining };
    }

    remaining -= length;
  }

  const last = nodes[nodes.length - 1];

  return { node: last, offset: last.nodeValue?.length ?? 0 };
}

/**
 * Cuts one block in two at the last word that still fits. Returns null when the
 * block cannot be split (tables, images, lists) or when no text fits.
 */
function splitBlock(
  block: HTMLElement,
  limit: number,
  contentWidth: number,
  host: HTMLElement,
): { head: HTMLElement; tail: HTMLElement } | null {
  if (!SPLITTABLE.has(block.tagName)) {
    return null;
  }

  const probe = block.cloneNode(false) as HTMLElement;
  probe.removeAttribute("style");
  probe.innerHTML = block.innerHTML;

  const frame = document.createElement("div");
  frame.className = "doc-content";
  frame.style.cssText = `position:absolute;top:0;left:0;width:${contentWidth}px;box-sizing:border-box;`;
  frame.append(probe);
  host.append(frame);

  try {
    const nodes = textNodesOf(probe);

    if (nodes.length === 0) {
      return null;
    }

    const total = nodes.reduce(
      (sum, node) => sum + (node.nodeValue?.length ?? 0),
      0,
    );

    if (total === 0) {
      return null;
    }

    const probeTop = probe.getBoundingClientRect().top;
    const heightAt = (node: Text, offset: number): number => {
      const range = document.createRange();
      range.setStart(probe, 0);
      range.setEnd(node, offset);
      const rect = range.getBoundingClientRect();

      return rect.height === 0 && rect.width === 0 ? 0 : rect.bottom - probeTop;
    };

    let low = 0;
    let high = total;
    let best: { node: Text; offset: number } | null = null;

    while (low <= high) {
      const middle = Math.floor((low + high) / 2);
      const point = pointAt(nodes, middle);

      if (heightAt(point.node, point.offset) <= limit) {
        best = point;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }

    if (!best) {
      return null;
    }

    // Do not leave half a word at the bottom of the sheet.
    const value = best.node.nodeValue ?? "";
    const space = value.lastIndexOf(" ", best.offset);
    const offset = space > 0 ? space + 1 : best.offset;

    if (offset <= 0) {
      return null;
    }

    const range = document.createRange();
    range.setStart(probe, 0);
    range.setEnd(best.node, offset);

    const head = block.cloneNode(false) as HTMLElement;
    head.removeAttribute("style");
    head.append(range.cloneContents());

    range.setStart(best.node, offset);
    range.setEnd(probe, probe.childNodes.length);

    const tail = block.cloneNode(false) as HTMLElement;
    tail.removeAttribute("style");
    tail.append(range.cloneContents());

    const hasContent = (element: HTMLElement): boolean =>
      Boolean(element.textContent?.length) || Boolean(element.querySelector("img,br"));

    if (!hasContent(head) || !hasContent(tail)) {
      return null;
    }

    return { head, tail };
  } finally {
    frame.remove();
  }
}

/**
 * Splits saved page HTML into one HTML string per sheet.
 *
 * `pageStarts` forces a new sheet before those blocks, so the preview breaks
 * where the writing area breaks: text written on sheet 2 of the editor also
 * starts sheet 2 of the rendered page.
 */
export function paginateHtml(
  html: string,
  metrics: PageMetrics,
  style: PageTextStyle,
  pageStarts: number[] = [],
): string[] {
  if (
    typeof document === "undefined" ||
    metrics.contentWidth < 40 ||
    metrics.contentHeight < 40
  ) {
    return [html];
  }

  const host = document.createElement("div");
  host.className = "doc-content";
  host.style.cssText =
    "position:fixed;top:0;left:-30000px;visibility:hidden;pointer-events:none;" +
    `font-family:${style.fontFamily};font-size:${style.fontSize}px;` +
    `line-height:${style.lineHeight};color:${style.color};`;
  document.body.append(host);

  const source = document.createElement("div");
  source.innerHTML = html;
  const queue = Array.from(source.children) as HTMLElement[];
  const limit = metrics.contentHeight;

  const makeSheet = (): HTMLElement => {
    const sheet = document.createElement("div");
    sheet.className = "doc-content";
    sheet.style.cssText = `width:${metrics.contentWidth}px;box-sizing:border-box;display:flow-root;`;
    host.append(sheet);
    return sheet;
  };

  const sheets: string[] = [];
  const forced = new Set(pageStarts);
  let sheet = makeSheet();
  let seen = 0;

  try {
    while (queue.length > 0) {
      const block = queue.shift() as HTMLElement;

      if (forced.has(seen) && sheet.children.length > 0) {
        sheets.push(sheet.innerHTML);
        sheet = makeSheet();
      }

      seen += 1;
      sheet.append(block);

      if (sheet.offsetHeight <= limit + 0.5) {
        continue;
      }

      if (sheet.children.length > 1) {
        sheet.removeChild(block);
        sheets.push(sheet.innerHTML);
        sheet = makeSheet();
        queue.unshift(block);
        continue;
      }

      const parts = splitBlock(block, limit, metrics.contentWidth, host);

      if (!parts) {
        // A table or image that is taller than a sheet keeps its own sheet.
        sheets.push(sheet.innerHTML);
        sheet = makeSheet();
        continue;
      }

      sheet.removeChild(block);
      sheet.append(parts.head);
      sheets.push(sheet.innerHTML);
      sheet = makeSheet();
      queue.unshift(parts.tail);
    }

    if (sheet.children.length > 0) {
      sheets.push(sheet.innerHTML);
    }
  } finally {
    host.remove();
  }

  return sheets.length > 0 ? sheets : [""];
}
