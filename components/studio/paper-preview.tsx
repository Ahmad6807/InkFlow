"use client";

import { PenLine } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";

import { cssFontFamily } from "@/lib/fonts";
import { hasRichContent } from "@/lib/rich-text";
import { PAPER_COLOR } from "@/lib/settings";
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
 * The rendered page. It is plain DOM (not a canvas), which is what lets tables,
 * images, shapes, colours and every other editor mark appear live — and lets
 * html2canvas capture exactly what is on screen.
 */
export function PaperPreview({
  html,
  paperRef,
  fontFamily,
  fontSize,
  lineHeight,
  inkColor,
  paperStyle,
}: PaperPreviewProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(760);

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

  const padding = Math.max(28, Math.round(width * 0.07));
  const linePx = Math.max(4, Math.round(fontSize * lineHeight));
  const background = paperBackground(paperStyle, linePx, padding);
  const empty = !hasRichContent(html);

  return (
    <div ref={wrapperRef} className="relative mx-auto w-full">
      <div
        ref={paperRef}
        data-paper
        className="paper-sheet relative mx-auto w-full overflow-hidden"
        style={{
          minHeight: Math.round(width * 1.414),
          padding: `${padding + 10}px ${padding}px`,
          backgroundColor: PAPER_COLOR,
          color: inkColor,
          fontFamily: cssFontFamily(fontFamily),
          fontSize: `${fontSize}px`,
          lineHeight,
          backgroundImage: background.backgroundImage,
          backgroundPosition: background.backgroundPosition,
        }}
      >
        {empty ? null : (
          <div
            className="doc-content"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        )}
      </div>

      {empty ? (
        <div className="paper-empty pointer-events-none absolute inset-0 flex items-center justify-center px-8">
          <div className="max-w-[300px] text-center">
            <span className="paper-empty-icon mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#f1ebdd] text-[#a2947a]">
              <PenLine className="h-5 w-5" />
            </span>
            <p className="mt-3 font-serif text-lg text-[#4b4336]">
              Your page is waiting
            </p>
            <p className="mt-1 text-xs leading-5 text-[#9a8d76]">
              Paste your text in the editor. Bold, colours, tables, images and
              shapes all appear here as you go.
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
