"use client";

import { PenLine } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

import type { EditorPageLayout } from "@/lib/editor-page";
import { cssFontFamily } from "@/lib/fonts";
import { hasRichContent } from "@/lib/rich-text";
import { PAPER_COLOR } from "@/lib/settings";
import { extractShapes, shapeSvgMarkup, type PageShape } from "@/lib/shapes";
import type { PaperStyle } from "@/lib/types";

const RULE_COLOR = "rgba(44, 58, 82, 0.17)";
const GRID_COLOR = "rgba(44, 58, 82, 0.12)";

interface PaperPreviewProps {
  html: string;
  paperRef: RefObject<HTMLDivElement | null>;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  inkColor: string;
  paperStyle: PaperStyle;
  /** Spacer for an uploaded font (em). Drawn fonts carry it in the file. */
  spacing?: { letterGap: number; wordGap: number } | null;
  /**
   * Page size and breaks measured by the writing area. The rendered sheets use
   * the same width and the same blocks per page, so page N holds exactly what
   * page N of the writing area holds.
   */
  layout?: EditorPageLayout | null;
}

/** Used only until the writing area has measured itself. */
function fallbackLayout(width: number): EditorPageLayout {
  const inset = Math.max(18, Math.round(width * 0.06));
  const contentWidth = Math.max(80, width - inset * 2);
  const contentHeight = Math.round(contentWidth * 1.414);
  const pad = inset;

  return {
    contentWidth,
    contentHeight,
    inset,
    pad,
    gap: 22,
    step: contentHeight + pad + 22,
    pageWidth: contentWidth + inset * 2,
    pageHeight: contentHeight + pad,
    pages: 1,
    breaks: [],
  };
}

function paperBackground(
  paperStyle: PaperStyle,
  linePx: number,
  padTop: number,
): { backgroundImage?: string; backgroundPosition?: string } {
  if (paperStyle === "plain") {
    return {};
  }

  const horizontal = `repeating-linear-gradient(to bottom, transparent 0, transparent ${linePx - 1}px, ${RULE_COLOR} ${linePx - 1}px, ${RULE_COLOR} ${linePx}px)`;

  if (paperStyle === "ruled") {
    return {
      backgroundImage: horizontal,
      backgroundPosition: `0px ${padTop}px`,
    };
  }

  const vertical = `repeating-linear-gradient(to right, transparent 0, transparent ${linePx - 1}px, ${GRID_COLOR} ${linePx - 1}px, ${GRID_COLOR} ${linePx}px)`;

  return {
    backgroundImage: `${horizontal}, ${vertical}`,
    backgroundPosition: `0px ${padTop}px, 0px 0px`,
  };
}

/** The top level blocks of the saved HTML, in the order the editor has them. */
function splitBlocks(html: string): string[] {
  const host = document.createElement("div");
  host.innerHTML = html;
  const blocks: string[] = [];

  for (const child of Array.from(host.children)) {
    if (
      child instanceof HTMLElement &&
      (child.hasAttribute("data-doc-shape") ||
        child.classList.contains("doc-shape-node"))
    ) {
      continue;
    }

    blocks.push(child.outerHTML);
  }

  return blocks;
}

/**
 * The rendered sheets. They use the writing area's text width and page height,
 * and the writing area tells us which block starts each new sheet, so the same
 * blocks land on the same page number in both places. The page only grows when
 * a single block (a tall table, for example) is taller than one page, so no
 * content is ever cut off.
 */
export function PaperPreview({
  html,
  paperRef,
  fontFamily,
  fontSize,
  lineHeight,
  inkColor,
  paperStyle,
  spacing = null,
  layout = null,
}: PaperPreviewProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const stackRef = useRef<HTMLDivElement | null>(null);
  const [frameWidth, setFrameWidth] = useState(0);
  const [stackHeight, setStackHeight] = useState(0);
  const [content, setContent] = useState<{
    blocks: string[];
    shapes: PageShape[];
  }>({ blocks: [], shapes: [] });

  const empty = !hasRichContent(html);

  useEffect(() => {
    if (empty) {
      setContent({ blocks: [], shapes: [] });
      return;
    }

    const { html: textHtml, shapes } = extractShapes(html);
    setContent({ blocks: splitBlocks(textHtml), shapes });
  }, [html, empty]);

  const attachStack = useCallback(
    (node: HTMLDivElement | null): void => {
      stackRef.current = node;
      paperRef.current = node;
    },
    [paperRef],
  );

  useEffect(() => {
    const frame = frameRef.current;
    const stack = stackRef.current;

    if (!frame || !stack) {
      return;
    }

    const measure = (): void => {
      setFrameWidth(frame.clientWidth);
      setStackHeight(stack.offsetHeight);
    };

    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    observer.observe(stack);

    return () => observer.disconnect();
  }, []);

  const geometry = layout ?? fallbackLayout(frameWidth || 720);
  const { blocks } = content;
  // The first block of each sheet, taken from the writing area.
  const bounds: number[] = [0];

  for (const point of layout?.breaks ?? []) {
    const index = Math.max(0, Math.min(blocks.length, point.index));

    if (index > bounds[bounds.length - 1]) {
      bounds.push(index);
    }
  }

  if (blocks.length > 0) {
    bounds.push(blocks.length);
  }

  const linePx = Math.max(4, Math.round(fontSize * lineHeight));
  const background = paperBackground(paperStyle, linePx, geometry.pad);
  const shapePages = content.shapes.reduce(
    (highest, shape) => Math.max(highest, shape.page + 1),
    0,
  );
  const total = Math.max(1, bounds.length - 1, shapePages);
  const scale = frameWidth > 0 ? Math.min(1, frameWidth / geometry.pageWidth) : 1;

  return (
    <div
      ref={frameRef}
      className="relative w-full"
      style={stackHeight > 0 ? { height: stackHeight * scale } : undefined}
    >
      <div
        style={{
          position: "absolute",
          top: 0,
          left: Math.max(0, (frameWidth - geometry.pageWidth * scale) / 2),
          width: geometry.pageWidth,
          transform: `scale(${scale})`,
          transformOrigin: "top left",
        }}
      >
        <div ref={attachStack} className="space-y-6">
          {Array.from({ length: total }, (_, index) => {
            const from = bounds[index] ?? blocks.length;
            const to = bounds[index + 1] ?? blocks.length;
            const pageBlocks = blocks.slice(from, to).join("");
            const pageShapes = content.shapes.filter(
              (shape) => shape.page === index,
            );

            return (
              <div key={index} className="relative">
                {total > 1 ? (
                  <p className="page-label">
                    Page {index + 1} of {total}
                  </p>
                ) : null}

                <div
                  data-paper-page
                  data-page-index={index}
                  className="paper-sheet relative mx-auto w-full"
                  style={{
                    minHeight: geometry.pageHeight,
                    padding: `${geometry.pad}px ${geometry.inset}px 0`,
                    backgroundColor: PAPER_COLOR,
                    color: inkColor,
                    fontFamily: cssFontFamily(fontFamily),
                    fontSize: `${fontSize}px`,
                    lineHeight,
                    ...(spacing
                      ? {
                          letterSpacing: `${spacing.letterGap}em`,
                          wordSpacing: `${spacing.wordGap}em`,
                        }
                      : {}),
                    backgroundImage: background.backgroundImage,
                    backgroundPosition: background.backgroundPosition,
                  }}
                >
                  <div
                    className="doc-content"
                    dangerouslySetInnerHTML={{ __html: pageBlocks }}
                  />

                  {pageShapes.length > 0 ? (
                    <div
                      className="paper-shape-layer"
                      style={{
                        left: geometry.inset,
                        width: geometry.contentWidth,
                        top: geometry.pad,
                        height: geometry.contentHeight,
                      }}
                    >
                      {pageShapes.map((shape, shapeIndex) => (
                        <div
                          key={shapeIndex}
                          className="paper-shape"
                          style={{
                            left: `${shape.x}%`,
                            top: `${shape.y}%`,
                            width: `${shape.w}%`,
                            height: `${shape.h}%`,
                          }}
                        >
                          <span
                            className="paper-shape-art"
                            dangerouslySetInnerHTML={{
                              __html: shapeSvgMarkup(shape),
                            }}
                          />
                          {shape.text.replace(/<[^>]+>/g, "").trim().length >
                          0 ? (
                            <div
                              className="paper-shape-text"
                              dangerouslySetInnerHTML={{ __html: shape.text }}
                            />
                          ) : null}
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {empty && index === 0 ? (
                    <div className="paper-empty pointer-events-none absolute inset-0 flex items-center justify-center px-8">
                      <div className="max-w-[300px] text-center">
                        <span className="paper-empty-icon mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#f1ebdd] text-[#a2947a]">
                          <PenLine className="h-5 w-5" />
                        </span>
                        <p className="mt-3 font-serif text-lg text-[#4b4336]">
                          Your page is waiting
                        </p>
                        <p className="mt-1 text-xs leading-5 text-[#9a8d76]">
                          Paste your text in the editor. Bold, colours, tables,
                          images and shapes all appear here as you go.
                        </p>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
