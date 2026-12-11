import { Extension, Mark, Node, mergeAttributes, type Editor } from "@tiptap/core";
import { Heading } from "@tiptap/extension-heading";

/**
 * Small custom Tiptap extensions used by the rich editor:
 *  - headings with a `variant` (Title / Subtitle) attribute
 *  - superscript and subscript marks
 *  - a "doc shape" block that can contain editable text
 *  - keyboard shortcuts for the actions the toolbar exposes
 */

export const StyledHeading = Heading.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      variant: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-variant"),
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.variant ? { "data-variant": attributes.variant } : {},
      },
    };
  },
});

export const Superscript = Mark.create({
  name: "superscript",
  parseHTML: () => [{ tag: "sup" }],
  renderHTML: () => ["sup", 0],
  addKeyboardShortcuts() {
    return {
      "Mod-Shift-.": () =>
        this.editor.chain().focus().toggleMark("superscript").run(),
    };
  },
});

export const Subscript = Mark.create({
  name: "subscript",
  parseHTML: () => [{ tag: "sub" }],
  renderHTML: () => ["sub", 0],
  addKeyboardShortcuts() {
    return {
      "Mod-Shift-,": () =>
        this.editor.chain().focus().toggleMark("subscript").run(),
    };
  },
});

export type ShapeKind = "rectangle" | "rounded" | "ellipse";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    docShape: {
      insertDocShape: (shape: ShapeKind) => ReturnType;
    };
  }
}

export const DocShape = Node.create({
  name: "docShape",
  group: "block",
  content: "block+",
  defining: true,

  addAttributes() {
    return {
      shape: {
        default: "rectangle" as ShapeKind,
        parseHTML: (element: HTMLElement) =>
          (element.getAttribute("data-doc-shape") as ShapeKind | null) ??
          "rectangle",
        renderHTML: (attributes: Record<string, unknown>) => ({
          "data-doc-shape": attributes.shape,
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-doc-shape]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { class: "doc-shape" }),
      0,
    ];
  },

  addCommands() {
    return {
      insertDocShape:
        (shape: ShapeKind) =>
        ({ chain }) =>
          chain()
            .insertContent({
              type: this.name,
              attrs: { shape },
              content: [{ type: "paragraph" }],
            })
            .run(),
    };
  },
});

const FONT_SIZE_STEPS = [12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 42, 48];

function stepFontSize(editor: Editor, direction: 1 | -1): boolean {
  const attributes = editor.getAttributes("textStyle");
  const current =
    Number.parseFloat(String(attributes.fontSize ?? "")) || 14;
  const found = FONT_SIZE_STEPS.findIndex((size) => size >= current);
  const index = found === -1 ? FONT_SIZE_STEPS.length - 1 : found;
  const next = Math.min(
    FONT_SIZE_STEPS.length - 1,
    Math.max(0, index + direction),
  );

  editor
    .chain()
    .focus()
    .setMark("textStyle", {
      ...attributes,
      fontSize: `${FONT_SIZE_STEPS[next]}px`,
    })
    .run();

  return true;
}

function applyHeadingShortcut(
  editor: Editor,
  level: 1 | 2,
  variant: "title" | "subtitle" | null,
): boolean {
  return editor
    .chain()
    .focus()
    .setHeading({ level })
    .updateAttributes("heading", { variant })
    .run();
}

export const EditorShortcuts = Extension.create({
  name: "editorShortcuts",

  addKeyboardShortcuts() {
    return {
      "Mod-Shift-h": () => {
        if (this.editor.isActive("highlight")) {
          return this.editor.chain().focus().unsetHighlight().run();
        }

        return this.editor
          .chain()
          .focus()
          .setHighlight({ color: "#fde68a" })
          .run();
      },
      "Mod-Alt-x": () =>
        this.editor
          .chain()
          .focus()
          .unsetAllMarks()
          .clearNodes()
          .unsetTextAlign()
          .run(),
      "Mod-]": () => stepFontSize(this.editor, 1),
      "Mod-[": () => stepFontSize(this.editor, -1),
      "Mod-Alt-t": () =>
        this.editor
          .chain()
          .focus()
          .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
          .run(),
      "Mod-Shift-l": () =>
        this.editor.chain().focus().setTextAlign("left").run(),
      "Mod-Shift-e": () =>
        this.editor.chain().focus().setTextAlign("center").run(),
      "Mod-Shift-r": () =>
        this.editor.chain().focus().setTextAlign("right").run(),
      "Mod-Shift-j": () =>
        this.editor.chain().focus().setTextAlign("justify").run(),
      "Mod-Alt-1": () => applyHeadingShortcut(this.editor, 1, "title"),
      "Mod-Alt-2": () => applyHeadingShortcut(this.editor, 2, "subtitle"),
      "Mod-Alt-3": () => applyHeadingShortcut(this.editor, 1, null),
      "Mod-Alt-4": () => applyHeadingShortcut(this.editor, 2, null),
      "Mod-Alt-0": () => this.editor.chain().focus().setParagraph().run(),
    };
  },
});
