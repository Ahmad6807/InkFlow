"use client";

import { PenLine } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";

import { cssFontFamily } from "@/lib/fonts";
import { pageMetrics, paginateHtml } from "@/lib/pagination";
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
  /** Blocks that must start a new sheet, taken from the writing area. */
  pageBreaks?: number[];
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

/**
 * The rendered sheets. The text is split into A4 pages the same way Word does
 * it, and each sheet draws the shapes that belong to it. It is plain DOM (not a
 * canvas), which is what lets tables, images, shapes, colours and every other
 * editor mark appear live — and lets html2canvas capture each sheet.
 */
export function PaperPreview({
  html,
  paperRef,
  fontFamily,
  fontSize,
  lineHeight,
  inkColor,
  paperStyle,
  pageBreaks = [],
}: PaperPreviewProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(760);
  const [fontTick, setFontTick] = useState(0);
  const [sheets, setSheets] = useState<string[]>([]);
  const [shapes, setShapes] = useState<PageShape[]>([]);

  useEffect(() => {
    const node = wrapperRef.current;

    if (!node) {
      return;
    }

    const measure = (): void => {
      const next = Math.round(node.getBoundingClientRect().width);

      if (next > 0) {
        setWidth(next);
      }
    };

    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Text wraps differently until the handwriting font is ready, so the page
  // breaks are measured again once the font has loaded.
  useEffect(() => {
    let cancelled = false;

    void document.fonts?.ready.then(() => {
      if (!cancelled) {
        setFontTick((tick) => tick + 1);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [fontFamily]);

  const metrics = pageMetrics(width);
  const fontCss = cssFontFamily(fontFamily);
  const empty = !hasRichContent(html);
  const breakKey = pageBreaks.join(",");

  useEffect(() => {
    if (empty) {
      setSheets([]);
      setShapes([]);
      return;
    }

    const { html: textHtml, shapes: found } = extractShapes(html);
    const result = paginateHtml(
      textHtml,
      pageMetrics(width),
      {
        fontFamily: fontCss,
        fontSize,
        lineHeight,
        color: inkColor,
      },
      breakKey ? breakKey.split(",").map(Number) : [],
    );

    setSheets(result);
    setShapes(found);
  }, [
    html,
    width,
    fontCss,
    fontSize,
    lineHeight,
    inkColor,
    empty,
    fontTick,
    breakKey,
  ]);

  const linePx = Math.max(4, Math.round(fontSize * lineHeight));
  const padTop = metrics.padding + 10;
  const background = paperBackground(paperStyle, linePx, padTop);
  const shapePages = shapes.reduce(
    (highest, shape) => Math.max(highest, shape.page + 1),
    0,
  );
  const total = Math.max(sheets.length, 1, shapePages);

  return (
    <div ref={paperRef} className="relative mx-auto w-full space-y-6">
      <div ref={wrapperRef} className="pointer-events-none absolute inset-x-0 top-0 h-px" />

      {Array.from({ length: total }, (_, index) => {
        const pageShapes = shapes.filter((shape) => shape.page === index);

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
              className="paper-sheet relative mx-auto w-full overflow-hidden"
              style={{
                minHeight: metrics.pageHeight,
                padding: `${padTop}px ${metrics.padding}px`,
                backgroundColor: PAPER_COLOR,
                color: inkColor,
                fontFamily: fontCss,
                fontSize: `${fontSize}px`,
                lineHeight,
                backgroundImage: background.backgroundImage,
                backgroundPosition: background.backgroundPosition,
              }}
            >
              <div
                className="doc-content"
                dangerouslySetInnerHTML={{ __html: sheets[index] ?? "" }}
              />

              {pageShapes.length > 0 ? (
                <div
                  className="paper-shape-layer"
                  style={{
                    left: metrics.padding,
                    right: metrics.padding,
                    top: padTop,
                    height: metrics.contentHeight,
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
                      {shape.text.replace(/<[^>]+>/g, "").trim().length > 0 ? (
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
  );
}
