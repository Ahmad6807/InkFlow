import type { Node as PMNode } from "@tiptap/pm/model";
import { NodeSelection } from "@tiptap/pm/state";
import type {
  EditorView,
  NodeView,
  ViewMutationRecord,
} from "@tiptap/pm/view";

import { editorPageGeometry } from "./editor-page";
import {
  SHAPE_DEFAULTS,
  isShapeKind,
  shapeSvgMarkup,
  type ShapeKind,
} from "./shapes";

/**
 * A Word-style shape in the writing area: it floats over the text, has eight
 * resize handles, and moves with a small grip. Position is kept as a page
 * number plus percentages, so the preview draws it in the same place on an A4
 * sheet.
 */

const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
type Handle = "move" | (typeof HANDLES)[number];

interface ShapeViewProps {
  node: PMNode;
  view: EditorView;
  getPos: () => number | undefined;
}

interface ShapeValues {
  kind: ShapeKind;
  x: number;
  y: number;
  w: number;
  h: number;
  page: number;
  fill: string;
  stroke: string;
  strokeWidth: number;
}

function toNumber(value: unknown, fallback: number): number {
  const parsed = Number.parseFloat(String(value ?? ""));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

export class DocShapeView implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;

  private view: EditorView;
  private getPos: () => number | undefined;
  private node: PMNode;
  private box: HTMLElement;
  private art: HTMLElement;

  constructor({ node, view, getPos }: ShapeViewProps) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;

    this.dom = document.createElement("div");
    this.dom.className = "doc-shape-node";
    this.dom.dataset.shapeHost = "1";

    this.box = document.createElement("div");
    this.box.className = "doc-shape-box";
    this.box.dataset.selected = "false";

    this.art = document.createElement("div");
    this.art.className = "doc-shape-art";
    this.art.setAttribute("contenteditable", "false");

    this.contentDOM = document.createElement("div");
    this.contentDOM.className = "doc-shape-text";

    const grip = document.createElement("span");
    grip.className = "doc-shape-grip";
    grip.setAttribute("contenteditable", "false");
    grip.setAttribute("title", "Drag the shape");
    grip.addEventListener("pointerdown", (event) => this.beginDrag(event, "move"));

    this.box.append(this.art, this.contentDOM, grip);

    for (const handle of HANDLES) {
      const dot = document.createElement("span");
      dot.className = "doc-shape-handle";
      dot.dataset.handle = handle;
      dot.setAttribute("contenteditable", "false");
      dot.addEventListener("pointerdown", (event) =>
        this.beginDrag(event, handle),
      );
      this.box.append(dot);
    }

    this.box.addEventListener("pointerdown", (event) => {
      if (event.target === this.box) {
        event.preventDefault();
        this.selectShape();
      }
    });

    this.dom.append(this.box);
    this.render();
  }

  update(node: PMNode): boolean {
    if (node.type.name !== this.node.type.name) {
      return false;
    }

    this.node = node;
    this.render();
    return true;
  }

  selectNode(): void {
    this.box.dataset.selected = "true";
  }

  deselectNode(): void {
    this.box.dataset.selected = "false";
  }

  stopEvent(event: Event): boolean {
    const target = event.target as HTMLElement | null;
    return Boolean(
      target?.closest(".doc-shape-grip, .doc-shape-handle"),
    );
  }

  ignoreMutation(mutation: ViewMutationRecord): boolean {
    if (mutation.type === "attributes") {
      return true;
    }

    const target = mutation.target as Node;
    return this.art === target || this.art.contains(target);
  }

  private values(): ShapeValues {
    const attributes = this.node.attrs;
    const kind = attributes.shape;

    return {
      kind: isShapeKind(kind) ? kind : "rectangle",
      x: toNumber(attributes.x, SHAPE_DEFAULTS.x),
      y: toNumber(attributes.y, SHAPE_DEFAULTS.y),
      w: toNumber(attributes.w, SHAPE_DEFAULTS.w),
      h: toNumber(attributes.h, SHAPE_DEFAULTS.h),
      page: Math.max(0, Math.round(toNumber(attributes.page, 0))),
      fill: String(attributes.fill ?? SHAPE_DEFAULTS.fill),
      stroke: String(attributes.stroke ?? SHAPE_DEFAULTS.stroke),
      strokeWidth: toNumber(attributes.strokeWidth, SHAPE_DEFAULTS.strokeWidth),
    };
  }

  private render(): void {
    const values = this.values();

    this.dom.style.setProperty("--shape-page", String(values.page));
    this.dom.style.setProperty("--shape-x", String(values.x));
    this.dom.style.setProperty("--shape-y", String(values.y));
    this.dom.style.setProperty("--shape-w", String(values.w));
    this.dom.style.setProperty("--shape-h", String(values.h));
    this.dom.dataset.kind = values.kind;

    this.art.innerHTML = shapeSvgMarkup(values);
  }

  private selectShape(): void {
    const pos = this.getPos();

    if (pos === undefined) {
      return;
    }

    const selection = NodeSelection.create(this.view.state.doc, pos);
    this.view.dispatch(this.view.state.tr.setSelection(selection));
    this.view.focus();
  }

  private apply(values: Record<string, number>, useHistory = false): void {
    const pos = this.getPos();

    if (pos === undefined) {
      return;
    }

    const transaction = this.view.state.tr;

    for (const [key, value] of Object.entries(values)) {
      transaction.setNodeAttribute(pos, key, value);
    }

    if (!useHistory) {
      transaction.setMeta("addToHistory", false);
    }

    if (transaction.docChanged) {
      this.view.dispatch(transaction);
    }
  }

  private beginDrag(event: PointerEvent, handle: Handle): void {
    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const pos = this.getPos();

    if (pos === undefined) {
      return;
    }

    this.selectShape();

    const prose = this.view.dom as HTMLElement;
    const geometry = editorPageGeometry(prose);
    const start = this.values();
    const startX = event.clientX;
    const startY = event.clientY;
    const startTop =
      geometry.pad +
      start.page * geometry.step +
      (start.y / 100) * geometry.contentHeight;
    const startBottom = startTop + (start.h / 100) * geometry.contentHeight;
    const target = event.currentTarget as HTMLElement;

    // Capture keeps the drag smooth when the pointer leaves the handle. It is
    // optional: some browsers refuse it for a pointer that is not active.
    try {
      target.setPointerCapture(event.pointerId);
    } catch {
      // Drag with the window listeners below instead.
    }

    const previousSelect = document.body.style.userSelect;
    document.body.style.userSelect = "none";

    const pageFromTop = (top: number): { page: number; y: number } => {
      const page = Math.max(
        0,
        Math.floor((top - geometry.pad + 1) / geometry.step),
      );

      return {
        page,
        y: ((top - geometry.pad - page * geometry.step) / geometry.contentHeight) * 100,
      };
    };

    const move = (moveEvent: PointerEvent): void => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      const dxPercent = (dx / geometry.contentWidth) * 100;

      if (handle === "move") {
        const top = startTop + dy;
        const { page, y } = pageFromTop(top);

        this.apply({
          x: round(clamp(start.x + dxPercent, 0, 100 - start.w)),
          y: round(clamp(y, 0, Math.max(0, 100 - start.h))),
          page,
        });
        return;
      }

      let x = start.x;
      let w = start.w;
      let h = start.h;
      let y = start.y;
      let page = start.page;

      if (handle.includes("e")) {
        w = start.w + dxPercent;
      }

      if (handle.includes("w")) {
        x = start.x + dxPercent;
        w = start.w - dxPercent;
      }

      if (handle.includes("s")) {
        h = start.h + (dy / geometry.contentHeight) * 100;
      }

      if (handle.includes("n")) {
        const top = startTop + dy;
        const next = pageFromTop(top);
        page = next.page;
        y = next.y;
        h = ((startBottom - top) / geometry.contentHeight) * 100;
      }

      if (w < 3) {
        if (handle.includes("w")) {
          x = start.x + start.w - 3;
        }

        w = 3;
      }

      if (h < 2) {
        if (handle.includes("n")) {
          y = start.y + start.h - 2;
        }

        h = 2;
      }

      this.apply({
        x: round(clamp(x, -20, 100)),
        y: round(clamp(y, -20, 100)),
        w: round(clamp(w, 3, 100)),
        h: round(clamp(h, 2, 100)),
        page: Math.max(0, page),
      });
    };

    const finish = (): void => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      document.body.style.userSelect = previousSelect;

      try {
        target.releasePointerCapture(event.pointerId);
      } catch {
        // Nothing was captured.
      }
    };

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  }
}
