"use client";

import { Color, FontFamily, FontSize, TextStyle } from "@tiptap/extension-text-style";
import { Highlight } from "@tiptap/extension-highlight";
import { Image } from "@tiptap/extension-image";
import { StarterKit } from "@tiptap/starter-kit";
import {
  Table,
  TableCell,
  TableHeader,
  TableRow,
} from "@tiptap/extension-table";
import { TextAlign } from "@tiptap/extension-text-align";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  Copy,
  Eraser,
  Highlighter,
  ImagePlus,
  IndentDecrease,
  IndentIncrease,
  Italic,
  List,
  ListOrdered,
  Minus,
  Paintbrush,
  Redo2,
  Rows3,
  Columns3,
  Strikethrough,
  Subscript as SubscriptIcon,
  Superscript as SuperscriptIcon,
  Table as TableIcon,
  Trash2,
  Underline as UnderlineIcon,
  Undo2,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  DocShape,
  EditorShortcuts,
  StyledHeading,
  Subscript,
  Superscript,
} from "@/lib/editor-extensions";
import {
  PAGE_BREAK_META,
  PageBreakSpacing,
} from "@/lib/page-break-plugin";
import {
  measureEditorPageBreaks,
  type EditorPageLayout,
} from "@/lib/editor-page";
import { cssFontFamily } from "@/lib/fonts";
import {
  SHAPE_DEFAULTS,
  SHAPE_LIBRARY,
  shapeSvgMarkup,
  type ShapeKind,
} from "@/lib/shapes";
import type { FontOption } from "@/lib/types";

interface RichEditorProps {
  initialContent: string;
  fonts: FontOption[];
  baseFamily: string;
  baseFontSize: number;
  baseLineHeight: number;
  inkColor: string;
  /** Spacer for an uploaded font (em). Drawn fonts carry it in the file. */
  spacing?: { letterGap: number; wordGap: number } | null;
  onChange: (html: string) => void;
  onNotice?: (message: string, type?: "success" | "error" | "info") => void;
  /** Page size and breaks, so the preview can show the same pages. */
  onPageLayout?: (layout: EditorPageLayout) => void;
}

interface CapturedFormat {
  marks: { type: string; attrs: Record<string, unknown> }[];
  block: { type: string; attrs: Record<string, unknown> };
}

const extensions = [
  StarterKit.configure({ heading: false }),
  StyledHeading.configure({ levels: [1, 2] }),
  TextStyle,
  Color,
  FontFamily,
  FontSize,
  Highlight.configure({ multicolor: true }),
  TextAlign.configure({ types: ["heading", "paragraph"] }),
  Table.configure({ resizable: false }),
  TableRow,
  TableHeader,
  TableCell,
  Image.configure({ allowBase64: true, inline: false }),
  Superscript,
  Subscript,
  DocShape,
  PageBreakSpacing,
  EditorShortcuts,
];

const FONT_SIZES = [12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 42, 48];

const STYLE_OPTIONS = [
  { value: "normal", label: "Normal" },
  { value: "title", label: "Title" },
  { value: "subtitle", label: "Subtitle" },
  { value: "heading1", label: "Heading 1" },
  { value: "heading2", label: "Heading 2" },
] as const;

type StyleValue = (typeof STYLE_OPTIONS)[number]["value"];

function normalizeFamily(value: unknown): string {
  return typeof value === "string"
    ? value.replace(/^["']|["']$/g, "").trim()
    : "";
}

function toHexColor(value: unknown, fallback: string): string {
  if (typeof value !== "string") {
    return fallback;
  }

  if (/^#[0-9a-f]{6}$/i.test(value)) {
    return value;
  }

  const match = value.match(
    /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i,
  );

  if (!match) {
    return fallback;
  }

  const channels = match.slice(1, 4).map((channel) =>
    Math.min(255, Number(channel)).toString(16).padStart(2, "0"),
  );

  return `#${channels.join("")}`;
}

function activeStyle(editor: Editor): StyleValue {
  if (!editor.isActive("heading")) {
    return "normal";
  }

  const attributes = editor.getAttributes("heading");
  const level = attributes.level;
  const variant = attributes.variant;

  if (level === 1) {
    return variant === "title" ? "title" : "heading1";
  }

  return variant === "subtitle" ? "subtitle" : "heading2";
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("The image could not be read."));
    reader.readAsDataURL(file);
  });
}

/** Shrinks large photos before embedding them, so pages stay reasonable. */
async function prepareImage(file: File): Promise<string> {
  if (file.type === "image/svg+xml" || file.type === "image/gif") {
    return readAsDataUrl(file);
  }

  if (typeof createImageBitmap !== "function") {
    return readAsDataUrl(file);
  }

  const bitmap = await createImageBitmap(file);
  const maxDimension = 1400;
  const scale = Math.min(
    1,
    maxDimension / Math.max(bitmap.width, bitmap.height),
  );

  if (scale === 1 && file.size < 700_000) {
    bitmap.close();
    return readAsDataUrl(file);
  }

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));

  const context = canvas.getContext("2d");

  if (!context) {
    bitmap.close();
    return readAsDataUrl(file);
  }

  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const type = file.type === "image/jpeg" ? "image/jpeg" : "image/png";
  return canvas.toDataURL(type, 0.86);
}

function ToolButton({
  label,
  active = false,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={`grid h-7 w-7 shrink-0 place-items-center rounded transition-colors disabled:opacity-35 ${
        active
          ? "bg-[#e7e3f1] text-[#3a4a6b] ring-1 ring-inset ring-[#c9bfa9]"
          : "text-[#5c5345] hover:bg-[#f1ebdd] hover:text-[#2b2620]"
      }`}
    >
      {children}
    </button>
  );
}

function Group({ children }: { children: ReactNode }) {
  return <div className="flex items-center gap-0.5">{children}</div>;
}

function Divider() {
  return <span className="mx-1 h-5 w-px shrink-0 bg-[#e7dfcf]" aria-hidden />;
}

/**
 * The rich text editor used by the "Your text" card.
 *
 * Home: styles, fonts, size, inline marks, colour/highlight, lists, alignment,
 * clear formatting and the two-step format painter.
 * Insert: tables (rows/columns before and after), images from the device, and
 * shapes that hold editable text.
 *
 * Everything is plain HTML in the editor state, which is what the paper preview
 * renders and what gets saved to the database.
 */
export function RichEditor({
  initialContent,
  fonts,
  baseFamily,
  baseFontSize,
  baseLineHeight,
  inkColor,
  spacing = null,
  onChange,
  onNotice,
  onPageLayout,
}: RichEditorProps) {
  const [tab, setTab] = useState<"home" | "insert">("home");
  const [highlightColor, setHighlightColor] = useState("#fde68a");
  const [tableRows, setTableRows] = useState(3);
  const [tableCols, setTableCols] = useState(3);
  const [copiedFormat, setCopiedFormat] = useState<CapturedFormat | null>(null);
  const [pageCount, setPageCount] = useState(1);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const shortcutHandler = useRef<(event: KeyboardEvent) => void>(() => {});
  const pageBreakSignature = useRef("");
  const pageLayoutSignature = useRef("");
  const pageLayoutHandler = useRef<(layout: EditorPageLayout) => void>(() => {});

  pageLayoutHandler.current = (layout: EditorPageLayout): void => {
    onPageLayout?.(layout);
  };

  const editor = useEditor({
    extensions,
    content: initialContent || "<p></p>",
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: {
        class: "tiptap doc-content",
        spellcheck: "true",
        "aria-label": "Rich text editor",
      },
    },
    onUpdate: ({ editor: current }) => {
      onChange(current.getHTML());
    },
  });

  const applyTextStyle = (patch: Record<string, string | null>): void => {
    if (!editor) {
      return;
    }

    const current = editor.getAttributes("textStyle");
    editor
      .chain()
      .focus()
      .setMark("textStyle", { ...current, ...patch })
      .run();
  };

  const applyBlockStyle = (value: StyleValue): void => {
    if (!editor) {
      return;
    }

    const chain = editor.chain().focus();

    if (value === "normal") {
      chain.setParagraph().run();
      return;
    }

    if (value === "title") {
      chain
        .setHeading({ level: 1 })
        .updateAttributes("heading", { variant: "title" })
        .run();
      return;
    }

    if (value === "subtitle") {
      chain
        .setHeading({ level: 2 })
        .updateAttributes("heading", { variant: "subtitle" })
        .run();
      return;
    }

    chain
      .setHeading({ level: value === "heading1" ? 1 : 2 })
      .updateAttributes("heading", { variant: null })
      .run();
  };

  const insertTableNow = (): void => {
    if (!editor) {
      return;
    }

    const rows = Math.min(12, Math.max(1, Math.round(tableRows) || 3));
    const cols = Math.min(12, Math.max(1, Math.round(tableCols) || 3));

    editor
      .chain()
      .focus()
      .insertTable({ rows, cols, withHeaderRow: true })
      .run();
  };

  const insertImageFile = async (file: File): Promise<void> => {
    if (!file.type.startsWith("image/")) {
      onNotice?.("Please choose an image file.", "error");
      return;
    }

    try {
      const src = await prepareImage(file);
      editor?.chain().focus().setImage({ src, alt: file.name }).run();
      onNotice?.("Image inserted — it is embedded in the page.", "success");
    } catch {
      onNotice?.("That image could not be read. Try a different file.", "error");
    }
  };

  const captureFormat = (): void => {
    if (!editor) {
      return;
    }

    const { from, to, $from } = editor.state.selection;
    const collected = new Map<
      string,
      { type: string; attrs: Record<string, unknown> }
    >();

    editor.state.doc.nodesBetween(from, to, (node) => {
      if (!node.isText) {
        return;
      }

      node.marks.forEach((mark) => {
        if (!collected.has(mark.type.name)) {
          collected.set(mark.type.name, {
            type: mark.type.name,
            attrs: { ...mark.attrs },
          });
        }
      });
    });

    if (collected.size === 0) {
      $from.marks().forEach((mark) => {
        collected.set(mark.type.name, {
          type: mark.type.name,
          attrs: { ...mark.attrs },
        });
      });
    }

    setCopiedFormat({
      marks: [...collected.values()],
      block: {
        type: $from.parent.type.name,
        attrs: { ...$from.parent.attrs },
      },
    });
    onNotice?.("Formatting copied. Select text, then apply it.", "success");
  };

  const applyCopiedFormat = (): void => {
    if (!editor || !copiedFormat) {
      return;
    }

    const chain = editor.chain().focus();
    const { block } = copiedFormat;

    if (block.type === "heading") {
      const level = block.attrs.level === 2 ? 2 : 1;
      chain.setHeading({ level }).updateAttributes("heading", {
        variant: block.attrs.variant ?? null,
      });
    } else {
      chain.setParagraph();
    }

    chain.unsetAllMarks();

    for (const mark of copiedFormat.marks) {
      if (editor.schema.marks[mark.type]) {
        chain.setMark(mark.type, mark.attrs);
      }
    }

    if (typeof block.attrs.textAlign === "string") {
      chain.setTextAlign(
        block.attrs.textAlign as "left" | "center" | "right" | "justify",
      );
    }

    chain.run();
    onNotice?.("Formatting applied.", "success");
  };

  const insertShape = (shape: ShapeKind): void => {
    editor?.chain().focus().insertDocShape(shape).run();
    onNotice?.(
      "Shape added — drag the small square to move it, or drag an edge to resize it.",
      "info",
    );
  };

  const updateShape = (attributes: Record<string, unknown>): void => {
    editor?.chain().focus().updateAttributes("docShape", attributes).run();
  };

  const deleteShape = (): void => {
    if (!editor) {
      return;
    }

    const { $from } = editor.state.selection;

    for (let depth = $from.depth; depth >= 1; depth -= 1) {
      const node = $from.node(depth);

      if (node.type.name === "docShape") {
        const from = $from.before(depth);
        editor
          .chain()
          .focus()
          .deleteRange({ from, to: from + node.nodeSize })
          .run();
        return;
      }
    }

    const after = $from.nodeAfter;

    if (after?.type.name === "docShape") {
      editor
        .chain()
        .focus()
        .deleteRange({ from: $from.pos, to: $from.pos + after.nodeSize })
        .run();
    }
  };

  shortcutHandler.current = (event: KeyboardEvent): void => {
    if (!editor || !(event.metaKey || event.ctrlKey) || !event.altKey) {
      return;
    }

    const key = event.key.toLowerCase();

    if (key === "i") {
      event.preventDefault();
      fileInputRef.current?.click();
    } else if (key === "c") {
      event.preventDefault();
      captureFormat();
    } else if (key === "v") {
      event.preventDefault();
      applyCopiedFormat();
    }
  };

  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      shortcutHandler.current(event);
    };

    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  // Word-style page breaks in the writing area: a block that would run off the
  // bottom of a sheet is pushed to the next sheet, and the sheets are painted
  // behind the text.
  useEffect(() => {
    if (!editor) {
      return;
    }

    let frame = 0;
    let lastWidth = 0;

    const run = (): void => {
      frame = 0;
      const prose = editor.view.dom as HTMLElement;
      lastWidth = Math.round(prose.clientWidth);

      const result = measureEditorPageBreaks(prose, editor.state.doc);
      setPageCount(result.pages);

      const layoutSignature = JSON.stringify(result.layout);

      if (layoutSignature !== pageLayoutSignature.current) {
        pageLayoutSignature.current = layoutSignature;
        pageLayoutHandler.current(result.layout);
      }

      // Only dispatch when the breaks really changed: the padding is applied
      // by a decoration, not by writing to the DOM, so typing stays smooth.
      const signature = JSON.stringify(result.breaks);

      if (signature === pageBreakSignature.current) {
        return;
      }

      pageBreakSignature.current = signature;
      const transaction = editor.state.tr;
      transaction.setMeta(PAGE_BREAK_META, result.breaks);
      transaction.setMeta("addToHistory", false);
      editor.view.dispatch(transaction);
    };

    const schedule = (): void => {
      if (frame === 0) {
        frame = window.requestAnimationFrame(run);
      }
    };

    const handleResize = (): void => {
      const prose = editor.view.dom as HTMLElement;

      if (Math.round(prose.clientWidth) !== lastWidth) {
        schedule();
      }
    };

    const observer = new ResizeObserver(handleResize);
    observer.observe(editor.view.dom as HTMLElement);
    editor.on("update", schedule);
    schedule();

    return () => {
      observer.disconnect();
      editor.off("update", schedule);

      if (frame !== 0) {
        window.cancelAnimationFrame(frame);
      }
    };
  }, [editor]);

  if (!editor) {
    return (
      <div className="flex min-h-[300px] items-center justify-center text-xs text-[#a99c84]">
        Loading editor…
      </div>
    );
  }

  const textStyle = editor.getAttributes("textStyle");
  const currentFamily = normalizeFamily(textStyle.fontFamily);
  const currentSize =
    Number.parseInt(String(textStyle.fontSize ?? ""), 10) || null;
  const currentColor = toHexColor(textStyle.color, inkColor);
  const inTable = editor.isActive("table");
  const inList = editor.isActive("bulletList") || editor.isActive("orderedList");
  const highlightActive = editor.isActive("highlight");
  const shapeSelected = editor.isActive("docShape");
  const shapeAttributes = editor.getAttributes("docShape") as Record<
    string,
    unknown
  >;
  const shapeFill =
    typeof shapeAttributes.fill === "string"
      ? shapeAttributes.fill
      : SHAPE_DEFAULTS.fill;
  const shapeStroke =
    typeof shapeAttributes.stroke === "string"
      ? shapeAttributes.stroke
      : SHAPE_DEFAULTS.stroke;
  const shapeStrokeWidth =
    Number(shapeAttributes.strokeWidth) || SHAPE_DEFAULTS.strokeWidth;
  const shapePage = Math.max(
    1,
    Math.round(Number(shapeAttributes.page ?? 0)) + 1,
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-1 border-b border-[#eee7d9] px-2 pt-1.5">
        {(["home", "insert"] as const).map((name) => (
          <button
            key={name}
            type="button"
            onClick={() => setTab(name)}
            aria-selected={tab === name}
            role="tab"
            className={`rounded-t-md border-b-2 px-3 py-1.5 text-xs font-semibold capitalize transition-colors ${
              tab === name
                ? "border-[#3a4a6b] text-[#2b2620]"
                : "border-transparent text-[#9a8d76] hover:text-[#5c5345]"
            }`}
          >
            {name}
          </button>
        ))}
        <span className="ml-auto pr-1 text-[10px] text-[#a99c84]">
          {editor.getText().length.toLocaleString()} chars
        </span>
      </div>

      {tab === "home" ? (
        <div className="space-y-1.5 border-b border-[#eee7d9] bg-[#faf6ee] px-2 py-2">
          <div className="editor-toolbar-row flex flex-wrap items-center gap-1">
            <Group>
              <ToolButton
                label="Undo (Ctrl/⌘ Z)"
                disabled={!editor.can().undo()}
                onClick={() => editor.chain().focus().undo().run()}
              >
                <Undo2 className="h-4 w-4" />
              </ToolButton>
              <ToolButton
                label="Redo (Ctrl/⌘ Shift Z)"
                disabled={!editor.can().redo()}
                onClick={() => editor.chain().focus().redo().run()}
              >
                <Redo2 className="h-4 w-4" />
              </ToolButton>
            </Group>

            <Divider />

            <select
              value={activeStyle(editor)}
              onChange={(event) =>
                applyBlockStyle(event.target.value as StyleValue)
              }
              aria-label="Text style"
              title="Text style"
              className="h-7 w-[98px] rounded-md border border-[#ddd4c2] bg-[#fffdf7] px-1.5 text-[11px] text-[#3e392f] outline-none focus:border-[#3a4a6b]"
            >
              {STYLE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>

            <select
              value={currentFamily}
              onChange={(event) =>
                applyTextStyle({
                  fontFamily: event.target.value
                    ? `"${event.target.value}"`
                    : null,
                })
              }
              aria-label="Selection font"
              title="Selection font"
              className="h-7 w-[112px] rounded-md border border-[#ddd4c2] bg-[#fffdf7] px-1.5 text-[11px] text-[#3e392f] outline-none focus:border-[#3a4a6b]"
            >
              <option value="">Page font</option>
              {fonts.map((font) => (
                <option key={font.key} value={font.family}>
                  {font.label}
                </option>
              ))}
            </select>

            <select
              value={currentSize ? String(currentSize) : ""}
              onChange={(event) =>
                applyTextStyle({
                  fontSize: event.target.value
                    ? `${event.target.value}px`
                    : null,
                })
              }
              aria-label="Selection font size"
              title="Selection font size"
              className="h-7 w-[68px] rounded-md border border-[#ddd4c2] bg-[#fffdf7] px-1.5 text-[11px] text-[#3e392f] outline-none focus:border-[#3a4a6b]"
            >
              <option value="">Auto</option>
              {FONT_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </div>

          <div className="editor-toolbar-row flex flex-wrap items-center gap-1">
            <Group>
              <ToolButton
                label="Bold (Ctrl/⌘ B)"
                active={editor.isActive("bold")}
                onClick={() => editor.chain().focus().toggleBold().run()}
              >
                <Bold className="h-4 w-4" />
              </ToolButton>
              <ToolButton
                label="Italic (Ctrl/⌘ I)"
                active={editor.isActive("italic")}
                onClick={() => editor.chain().focus().toggleItalic().run()}
              >
                <Italic className="h-4 w-4" />
              </ToolButton>
              <ToolButton
                label="Underline (Ctrl/⌘ U)"
                active={editor.isActive("underline")}
                onClick={() => editor.chain().focus().toggleUnderline().run()}
              >
                <UnderlineIcon className="h-4 w-4" />
              </ToolButton>
              <ToolButton
                label="Strikethrough (Ctrl/⌘ Shift S)"
                active={editor.isActive("strike")}
                onClick={() => editor.chain().focus().toggleStrike().run()}
              >
                <Strikethrough className="h-4 w-4" />
              </ToolButton>
              <ToolButton
                label="Superscript (Ctrl/⌘ Shift .)"
                active={editor.isActive("superscript")}
                onClick={() =>
                  editor.chain().focus().toggleMark("superscript").run()
                }
              >
                <SuperscriptIcon className="h-4 w-4" />
              </ToolButton>
              <ToolButton
                label="Subscript (Ctrl/⌘ Shift ,)"
                active={editor.isActive("subscript")}
                onClick={() =>
                  editor.chain().focus().toggleMark("subscript").run()
                }
              >
                <SubscriptIcon className="h-4 w-4" />
              </ToolButton>
            </Group>

            <Divider />

            <label
              title="Text colour"
              className="relative grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded text-[#5c5345] hover:bg-[#f1ebdd]"
            >
              <Baseline className="h-4 w-4" />
              <span
                aria-hidden
                className="absolute bottom-0.5 h-0.5 w-4 rounded-full"
                style={{ backgroundColor: currentColor }}
              />
              <input
                type="color"
                value={currentColor}
                onChange={(event) =>
                  applyTextStyle({ color: event.target.value })
                }
                aria-label="Text colour"
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>

            <ToolButton
              label="Highlight (Ctrl/⌘ Shift H)"
              active={highlightActive}
              onClick={() => {
                if (highlightActive) {
                  editor.chain().focus().unsetHighlight().run();
                } else {
                  editor
                    .chain()
                    .focus()
                    .setHighlight({ color: highlightColor })
                    .run();
                }
              }}
            >
              <Highlighter className="h-4 w-4" />
            </ToolButton>

            <label
              title="Highlight colour"
              className="relative grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded hover:bg-[#f1ebdd]"
            >
              <span
                className="h-4 w-4 rounded-[3px] border border-black/15"
                style={{ backgroundColor: highlightColor }}
              />
              <input
                type="color"
                value={highlightColor}
                onChange={(event) => {
                  setHighlightColor(event.target.value);

                  if (highlightActive) {
                    editor
                      .chain()
                      .focus()
                      .setHighlight({ color: event.target.value })
                      .run();
                  }
                }}
                aria-label="Highlight colour"
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
          </div>

          <div className="editor-toolbar-row flex flex-wrap items-center gap-1">
            <Group>
              <ToolButton
                label="Bulleted list (Ctrl/⌘ Shift 8)"
                active={editor.isActive("bulletList")}
                onClick={() =>
                  editor.chain().focus().toggleBulletList().run()
                }
              >
                <List className="h-4 w-4" />
              </ToolButton>
              <ToolButton
                label="Numbered list (Ctrl/⌘ Shift 7)"
                active={editor.isActive("orderedList")}
                onClick={() =>
                  editor.chain().focus().toggleOrderedList().run()
                }
              >
                <ListOrdered className="h-4 w-4" />
              </ToolButton>
              <ToolButton
                label="Decrease list indent"
                disabled={!inList}
                onClick={() =>
                  editor.chain().focus().liftListItem("listItem").run()
                }
              >
                <IndentDecrease className="h-4 w-4" />
              </ToolButton>
              <ToolButton
                label="Increase list indent"
                disabled={!inList}
                onClick={() =>
                  editor.chain().focus().sinkListItem("listItem").run()
                }
              >
                <IndentIncrease className="h-4 w-4" />
              </ToolButton>
            </Group>

            <Divider />

            <Group>
              <ToolButton
                label="Align left (Ctrl/⌘ Shift L)"
                active={editor.isActive({ textAlign: "left" })}
                onClick={() => editor.chain().focus().setTextAlign("left").run()}
              >
                <AlignLeft className="h-4 w-4" />
              </ToolButton>
              <ToolButton
                label="Align centre (Ctrl/⌘ Shift E)"
                active={editor.isActive({ textAlign: "center" })}
                onClick={() =>
                  editor.chain().focus().setTextAlign("center").run()
                }
              >
                <AlignCenter className="h-4 w-4" />
              </ToolButton>
              <ToolButton
                label="Align right (Ctrl/⌘ Shift R)"
                active={editor.isActive({ textAlign: "right" })}
                onClick={() =>
                  editor.chain().focus().setTextAlign("right").run()
                }
              >
                <AlignRight className="h-4 w-4" />
              </ToolButton>
              <ToolButton
                label="Justify (Ctrl/⌘ Shift J)"
                active={editor.isActive({ textAlign: "justify" })}
                onClick={() =>
                  editor.chain().focus().setTextAlign("justify").run()
                }
              >
                <AlignJustify className="h-4 w-4" />
              </ToolButton>
            </Group>

            <Divider />

            <Group>
              <ToolButton
                label="Copy formatting (Ctrl/⌘ Alt C)"
                onClick={captureFormat}
              >
                <Copy className="h-4 w-4" />
              </ToolButton>
              <ToolButton
                label={
                  copiedFormat
                    ? "Apply copied formatting (Ctrl/⌘ Alt V)"
                    : "Copy a format first"
                }
                disabled={!copiedFormat}
                onClick={applyCopiedFormat}
              >
                <Paintbrush className="h-4 w-4" />
              </ToolButton>
              <ToolButton
                label="Clear formatting (Ctrl/⌘ Alt X)"
                onClick={() =>
                  editor
                    .chain()
                    .focus()
                    .unsetAllMarks()
                    .clearNodes()
                    .unsetTextAlign()
                    .run()
                }
              >
                <Eraser className="h-4 w-4" />
              </ToolButton>
            </Group>
          </div>
        </div>
      ) : (
        <div className="space-y-2 border-b border-[#eee7d9] bg-[#faf6ee] px-2 py-2">
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#a0947d]">
                Table
              </p>
              <div className="mt-1 flex items-center gap-1">
                <label className="flex items-center gap-1 text-[10px] text-[#8a7f6c]">
                  Rows
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={tableRows}
                    onChange={(event) =>
                      setTableRows(Number(event.target.value))
                    }
                    className="h-7 w-12 rounded-md border border-[#ddd4c2] bg-[#fffdf7] px-1 text-center text-[11px] outline-none focus:border-[#3a4a6b]"
                  />
                </label>
                <label className="flex items-center gap-1 text-[10px] text-[#8a7f6c]">
                  Cols
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={tableCols}
                    onChange={(event) =>
                      setTableCols(Number(event.target.value))
                    }
                    className="h-7 w-12 rounded-md border border-[#ddd4c2] bg-[#fffdf7] px-1 text-center text-[11px] outline-none focus:border-[#3a4a6b]"
                  />
                </label>
                <button
                  type="button"
                  onClick={insertTableNow}
                  className="inline-flex h-7 items-center gap-1 rounded-md bg-[#3a4a6b] px-2.5 text-[11px] font-medium text-[#fdf8ec] hover:bg-[#2f3a54]"
                >
                  <TableIcon className="h-3.5 w-3.5" />
                  Insert
                </button>
              </div>
            </div>

            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#a0947d]">
                Table tools
              </p>
              <div className="mt-1 flex flex-wrap gap-1">
                <MiniButton
                  label="Insert row below"
                  disabled={!inTable}
                  onClick={() => editor.chain().focus().addRowAfter().run()}
                >
                  <Rows3 className="h-3.5 w-3.5" />
                  Row
                </MiniButton>
                <MiniButton
                  label="Insert column to the right"
                  disabled={!inTable}
                  onClick={() => editor.chain().focus().addColumnAfter().run()}
                >
                  <Columns3 className="h-3.5 w-3.5" />
                  Column
                </MiniButton>
                <MiniButton
                  label="Delete row"
                  disabled={!inTable}
                  onClick={() => editor.chain().focus().deleteRow().run()}
                >
                  <Minus className="h-3.5 w-3.5" />
                  Row
                </MiniButton>
                <MiniButton
                  label="Delete column"
                  disabled={!inTable}
                  onClick={() => editor.chain().focus().deleteColumn().run()}
                >
                  <Minus className="h-3.5 w-3.5" />
                  Column
                </MiniButton>
                <MiniButton
                  label="Delete table"
                  disabled={!inTable}
                  onClick={() => editor.chain().focus().deleteTable().run()}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Table
                </MiniButton>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-start gap-4 border-t border-[#eee7d9] pt-2">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#a0947d]">
                Image
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-1 inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#d8cfbd] bg-[#fffdf7] px-3 text-[11px] font-medium text-[#4b4336] hover:bg-[#f2ecdf]"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                Choose image
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                hidden
                aria-label="Choose an image from your device"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";

                  if (file) {
                    void insertImageFile(file);
                  }
                }}
              />
            </div>

            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#a0947d]">
                Shapes
              </p>
              <div className="mt-1 flex flex-wrap gap-1">
                {SHAPE_LIBRARY.map((shape) => (
                  <button
                    key={shape.kind}
                    type="button"
                    title={`Insert ${shape.label.toLowerCase()}`}
                    onClick={() => insertShape(shape.kind)}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-[#d8cfbd] bg-[#fffdf7] px-1.5 text-[10px] font-medium text-[#4b4336] hover:bg-[#f2ecdf]"
                  >
                    <span
                      aria-hidden
                      className="h-3.5 w-4 text-[#3e392f]"
                      dangerouslySetInnerHTML={{
                        __html: shapeSvgMarkup({
                          kind: shape.kind,
                          fill: "none",
                          stroke: "currentColor",
                          strokeWidth: 1.5,
                        }),
                      }}
                    />
                    {shape.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {shapeSelected ? (
            <div className="flex flex-wrap items-end gap-2 border-t border-[#eee7d9] pt-2">
              <p className="w-full text-[10px] font-semibold uppercase tracking-[0.1em] text-[#a0947d]">
                Selected shape
              </p>

              <label
                title="Shape fill"
                className="flex items-center gap-1 text-[10px] text-[#8a7f6c]"
              >
                Fill
                <input
                  type="color"
                  value={shapeFill === "none" ? "#ffffff" : shapeFill}
                  onChange={(event) => updateShape({ fill: event.target.value })}
                  aria-label="Shape fill"
                  className="h-6 w-8 cursor-pointer rounded border border-[#ddd4c2] bg-[#fffdf7] p-0.5"
                />
              </label>

              <button
                type="button"
                onClick={() => updateShape({ fill: "none" })}
                className="h-7 rounded-md border border-[#ddd4c2] bg-[#fffdf7] px-2 text-[10px] font-medium text-[#5c5345] hover:bg-[#f2ecdf]"
              >
                No fill
              </button>

              <label
                title="Shape outline colour"
                className="flex items-center gap-1 text-[10px] text-[#8a7f6c]"
              >
                Line
                <input
                  type="color"
                  value={shapeStroke}
                  onChange={(event) =>
                    updateShape({ stroke: event.target.value })
                  }
                  aria-label="Shape outline colour"
                  className="h-6 w-8 cursor-pointer rounded border border-[#ddd4c2] bg-[#fffdf7] p-0.5"
                />
              </label>

              <label className="flex items-center gap-1 text-[10px] text-[#8a7f6c]">
                Weight
                <input
                  type="range"
                  min={1}
                  max={8}
                  step={1}
                  value={shapeStrokeWidth}
                  onChange={(event) =>
                    updateShape({ strokeWidth: Number(event.target.value) })
                  }
                  aria-label="Shape line width"
                  className="w-16 accent-[#3a4a6b]"
                />
              </label>

              <label className="flex items-center gap-1 text-[10px] text-[#8a7f6c]">
                Page
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={shapePage}
                  onChange={(event) =>
                    updateShape({
                      page: Math.max(
                        0,
                        Math.round(Number(event.target.value)) - 1,
                      ),
                    })
                  }
                  aria-label="Shape page"
                  className="h-7 w-12 rounded-md border border-[#ddd4c2] bg-[#fffdf7] px-1 text-center text-[11px] outline-none focus:border-[#3a4a6b]"
                />
              </label>

              <button
                type="button"
                onClick={deleteShape}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-[#e6c9c4] bg-[#fffdf7] px-2 text-[10px] font-medium text-[#a92f20] hover:bg-[#fbedeb]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Shape
              </button>
            </div>
          ) : null}

          <p className="text-[10px] leading-4 text-[#a99c84]">
            Images are embedded in the page and saved with it. A shape floats
            over the text: drag the small square to move it, drag an edge to
            resize it, and click inside it to type. It appears on the page you
            pick.
          </p>
        </div>
      )}

      <div
        className="doc-editor min-h-[240px] flex-1 overflow-y-auto"
        style={{
          fontFamily: cssFontFamily(baseFamily),
          fontSize: `${baseFontSize}px`,
          lineHeight: baseLineHeight,
          // The writing area is white paper in both themes, so the text uses the
          // ink colour, never the theme text colour (white ink on white paper).
          color: inkColor,
          ...(spacing
            ? {
                letterSpacing: `${spacing.letterGap}em`,
                wordSpacing: `${spacing.wordGap}em`,
              }
            : {}),
        }}
      >
        <EditorContent editor={editor} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#eee7d9] px-3 py-1.5">
        <span className="text-[10px] text-[#a99c84]">
          {pageCount === 1 ? "1 page" : `${pageCount} pages`} · select text, then
          use the toolbar.
        </span>
        <details className="relative">
          <summary className="cursor-pointer text-[10px] font-medium text-[#7c6f58] hover:text-[#2b2620]">
            Keyboard shortcuts
          </summary>
          <div className="absolute right-0 z-20 mt-1 w-[360px] rounded-lg border border-[#ded5c4] bg-[#fffdf7] p-2.5 text-[10px] leading-5 text-[#6c6151] shadow-xl">
            <div className="grid grid-cols-2 gap-x-3">
              <Shortcut keys="Ctrl/⌘ B">Bold</Shortcut>
              <Shortcut keys="Ctrl/⌘ I">Italic</Shortcut>
              <Shortcut keys="Ctrl/⌘ U">Underline</Shortcut>
              <Shortcut keys="Ctrl/⌘ Shift S">Strikethrough</Shortcut>
              <Shortcut keys="Ctrl/⌘ Shift H">Highlight</Shortcut>
              <Shortcut keys="Ctrl/⌘ Shift .">Superscript</Shortcut>
              <Shortcut keys="Ctrl/⌘ Shift ,">Subscript</Shortcut>
              <Shortcut keys="Ctrl/⌘ ] / [">Font size</Shortcut>
              <Shortcut keys="Ctrl/⌘ Shift L/E/R/J">Alignment</Shortcut>
              <Shortcut keys="Ctrl/⌘ Shift 7/8">Numbered / bullets</Shortcut>
              <Shortcut keys="Ctrl/⌘ Alt 1–4 / 0">Title, subtitle, H1, H2, normal</Shortcut>
              <Shortcut keys="Ctrl/⌘ Alt X">Clear formatting</Shortcut>
              <Shortcut keys="Ctrl/⌘ Alt C / V">Copy / apply format</Shortcut>
              <Shortcut keys="Ctrl/⌘ Alt T">Insert table</Shortcut>
              <Shortcut keys="Ctrl/⌘ Alt I">Insert image</Shortcut>
              <Shortcut keys="Ctrl/⌘ Z">Undo</Shortcut>
            </div>
          </div>
        </details>
      </div>
    </div>
  );
}

function MiniButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className="inline-flex h-7 items-center gap-1 rounded-md border border-[#ddd4c2] bg-[#fffdf7] px-1.5 text-[10px] font-medium text-[#5c5345] hover:bg-[#f2ecdf] disabled:opacity-35"
    >
      {children}
    </button>
  );
}

function Shortcut({ keys, children }: { keys: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-2 border-b border-dashed border-[#f0e9dc] py-0.5 last:border-0">
      <span>{children}</span>
      <kbd className="shrink-0 rounded bg-[#f3ede1] px-1 py-0.5 font-mono text-[9px] text-[#7c6f58]">
        {keys}
      </kbd>
    </div>
  );
}
