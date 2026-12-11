import type { Node as PMNode } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";

import type { PageBreak } from "./page-break-plugin";

/**
 * Page geometry for the writing area.
 *
 * The editor shows paper-sized sheets like Word: text that reaches the bottom
 * edge moves to the next sheet, and the sheets are separated by a gap. Only the
 * top of a block is pushed down, so text is never cut in half.
 */

export const EDITOR_PAGE_INSET = 16;
export const EDITOR_PAGE_PAD = 18;
export const EDITOR_PAGE_GAP = 22;

export interface EditorPageGeometry {
  contentWidth: number;
  contentHeight: number;
  step: number;
  pad: number;
  gap: number;
  inset: number;
}

export interface EditorPages {
  pages: number;
  breaks: PageBreak[];
  /** Index of the blocks (shapes not counted) that start a new sheet. */
  pageStarts: number[];
}

function isShapeHost(element: Element): boolean {
  return element.classList.contains("doc-shape-node");
}

export function editorPageGeometry(prose: HTMLElement): EditorPageGeometry {
  const inset = EDITOR_PAGE_INSET;
  const contentWidth = Math.max(80, prose.clientWidth - inset * 2);
  const contentHeight = Math.round(contentWidth * 1.414);

  return {
    contentWidth,
    contentHeight,
    step: contentHeight + EDITOR_PAGE_PAD + EDITOR_PAGE_GAP,
    pad: EDITOR_PAGE_PAD,
    gap: EDITOR_PAGE_GAP,
    inset,
  };
}

/**
 * Measures the writing area and returns the padding each new sheet needs.
 * The padding already on the DOM is taken off first, so the measurement is of
 * the natural flow and deleting text can pull a block back up a sheet.
 */
export function measureEditorPageBreaks(
  prose: HTMLElement,
  doc: PMNode,
): EditorPages {
  const geometry = editorPageGeometry(prose);
  const { contentHeight, step, pad } = geometry;

  prose.style.setProperty("--page-h", String(contentHeight));
  prose.style.setProperty("--page-top", String(step));
  prose.style.setProperty("--page-pad", String(pad));
  prose.style.setProperty("--page-gap", String(geometry.gap));
  prose.style.setProperty("--page-w", `${geometry.contentWidth}px`);
  prose.style.setProperty("--page-inset", `${geometry.inset}px`);

  const positions: number[] = [];
  doc.forEach((_node, offset) => {
    positions.push(offset);
  });

  const blocks = Array.from(prose.children);
  const breaks: PageBreak[] = [];
  const pageStarts: number[] = [];

  let pageTop = pad;
  let shift = 0;
  let oldPads = 0;
  let pages = 1;
  let flowIndex = 0;

  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index];

    if (!block || !(block instanceof HTMLElement) || isShapeHost(block)) {
      continue;
    }

    const currentFlow = flowIndex;
    flowIndex += 1;

    // Padding on an earlier block moves this one down but does not move the
    // block that carries it, so only earlier padding is taken off.
    const applied = Number.parseFloat(block.style.paddingTop) || 0;
    const height = block.offsetHeight - applied;

    if (height <= 0) {
      oldPads += applied;
      continue;
    }

    let top = block.offsetTop - oldPads + shift;

    if (
      top + height > pageTop + contentHeight + 0.5 &&
      top > pageTop + 0.5 &&
      height <= contentHeight
    ) {
      const nextTop = pageTop + step;
      const push = nextTop - top;
      const position = positions[index];

      if (push > 0 && position !== undefined) {
        breaks.push({ pos: position, pad: push });
        pageStarts.push(currentFlow);
        shift += push;
        top = nextTop;
        pageTop = nextTop;
      }
    }

    oldPads += applied;

    const pageOfEnd = Math.ceil((top + height - pad) / step - 0.0001);
    pages = Math.max(pages, pageOfEnd);
  }

  return { pages, breaks, pageStarts };
}

/** The sheet the caret is on (zero based). */
export function editorPageAtPos(view: EditorView, pos: number): number {
  const prose = view.dom as HTMLElement;
  const geometry = editorPageGeometry(prose);
  const box = prose.getBoundingClientRect();
  const caret = view.coordsAtPos(Math.max(0, pos));
  const offset = caret.top - box.top - geometry.pad;

  return Math.max(0, Math.floor(offset / geometry.step));
}
