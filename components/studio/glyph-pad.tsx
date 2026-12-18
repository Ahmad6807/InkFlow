"use client";

import {
  useCallback,
  useEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
} from "react";

import {
  ASCENDER_Y,
  BASELINE_Y,
  CAP_HEIGHT_Y,
  DEFAULT_BRUSH_PX,
  DESCENDER_Y,
  GLYPH_CANVAS_SIZE,
  MAX_BRUSH_PX,
  MIN_BRUSH_PX,
  X_HEIGHT_Y,
  type StrokePoint,
} from "@/lib/glyph-set";

interface GlyphPadProps {
  character: string;
  strokes: StrokePoint[][];
  onChange: (strokes: StrokePoint[][]) => void;
}

const MIN_POINT_DISTANCE = 1.4;
const INK = "#25324a";

function paintStrokes(
  context: CanvasRenderingContext2D,
  strokes: StrokePoint[][],
): void {
  context.save();
  context.strokeStyle = INK;
  context.fillStyle = INK;
  context.lineCap = "round";
  context.lineJoin = "round";

  for (const stroke of strokes) {
    if (stroke.length === 1) {
      context.beginPath();
      context.arc(stroke[0].x, stroke[0].y, stroke[0].w / 2, 0, Math.PI * 2);
      context.fill();
      continue;
    }

    for (let index = 0; index < stroke.length - 1; index += 1) {
      const from = stroke[index];
      const to = stroke[index + 1];

      context.lineWidth = (from.w + to.w) / 2;
      context.beginPath();
      context.moveTo(from.x, from.y);
      context.lineTo(to.x, to.y);
      context.stroke();
    }

    // Round caps on every join keep a fast, wide stroke continuous.
    for (const point of stroke) {
      context.beginPath();
      context.arc(point.x, point.y, Math.max(0.5, point.w / 2 - 0.4), 0, Math.PI * 2);
      context.fill();
    }
  }

  context.restore();
}

function drawGuides(context: CanvasRenderingContext2D): void {
  const guides: { y: number; color: string; dash: number[]; label: string }[] = [
    { y: ASCENDER_Y, color: "rgba(150, 158, 172, 0.55)", dash: [3, 5], label: "ascender" },
    { y: CAP_HEIGHT_Y, color: "rgba(120, 142, 174, 0.55)", dash: [4, 4], label: "cap height" },
    { y: X_HEIGHT_Y, color: "rgba(90, 125, 170, 0.6)", dash: [4, 4], label: "x-height" },
    { y: BASELINE_Y, color: "rgba(190, 110, 92, 0.7)", dash: [], label: "baseline" },
    { y: DESCENDER_Y, color: "rgba(176, 166, 148, 0.6)", dash: [3, 5], label: "descender" },
  ];

  context.save();
  context.lineWidth = 1;
  context.font = "9px ui-sans-serif, system-ui, sans-serif";
  context.textAlign = "right";
  context.textBaseline = "bottom";

  for (const guide of guides) {
    context.strokeStyle = guide.color;
    context.setLineDash(guide.dash);
    context.beginPath();
    context.moveTo(0, guide.y + 0.5);
    context.lineTo(GLYPH_CANVAS_SIZE, guide.y + 0.5);
    context.stroke();

    context.fillStyle = guide.color;
    context.setLineDash([]);
    context.fillText(guide.label, GLYPH_CANVAS_SIZE - 6, guide.y - 3);
  }

  context.restore();
}

/**
 * The drawing surface for one glyph. Pointer events (mouse, pen, touch) are
 * captured so a stroke that leaves the canvas is not cut off. Pen width is
 * taken from pointer speed and pen pressure, which makes the line swell and
 * taper like real ink instead of a constant-width hairline.
 */
export function GlyphPad({ character, strokes, onChange }: GlyphPadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeStroke = useRef<StrokePoint[] | null>(null);
  const lastSampleTime = useRef(0);
  const strokesRef = useRef(strokes);

  strokesRef.current = strokes;

  const draw = useCallback(() => {
    const canvas = canvasRef.current;

    if (!canvas) {
      return;
    }

    const context = canvas.getContext("2d");

    if (!context) {
      return;
    }

    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const pixels = Math.round(GLYPH_CANVAS_SIZE * ratio);

    if (canvas.width !== pixels) {
      canvas.width = pixels;
      canvas.height = pixels;
    }

    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.fillStyle = "#fffdf7";
    context.fillRect(0, 0, GLYPH_CANVAS_SIZE, GLYPH_CANVAS_SIZE);
    drawGuides(context);

    const committed = strokesRef.current ?? [];
    const active = activeStroke.current;
    paintStrokes(context, active ? [...committed, active] : committed);
  }, []);

  useEffect(() => {
    draw();
  }, [draw, character, strokes]);

  const pointFrom = (
    event: { clientX: number; clientY: number },
    width: number,
    rect: DOMRect,
  ): StrokePoint => ({
    x: ((event.clientX - rect.left) / rect.width) * GLYPH_CANVAS_SIZE,
    y: ((event.clientY - rect.top) / rect.height) * GLYPH_CANVAS_SIZE,
    w: width,
  });

  const handlePointerDown = (
    event: ReactPointerEvent<HTMLCanvasElement>,
  ): void => {
    event.preventDefault();

    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture can be unavailable; drawing still works.
    }

    const rect = event.currentTarget.getBoundingClientRect();
    activeStroke.current = [
      pointFrom(event, DEFAULT_BRUSH_PX, rect),
    ];
    lastSampleTime.current = performance.now();
    draw();
  };

  const addSample = (
    event: PointerEvent,
    rect: DOMRect,
  ): void => {
    const stroke = activeStroke.current;

    if (!stroke || stroke.length === 0) {
      return;
    }

    const previous = stroke[stroke.length - 1];
    const rawPoint = {
      clientX: event.clientX,
      clientY: event.clientY,
    };
    const next = pointFrom(rawPoint, previous.w, rect);
    const distance = Math.hypot(next.x - previous.x, next.y - previous.y);

    if (distance < MIN_POINT_DISTANCE) {
      return;
    }

    const now = performance.now();
    const elapsed = Math.max(1, now - lastSampleTime.current);
    lastSampleTime.current = now;

    // Faster movement draws a thinner line, like a real pen lifting.
    const speed = distance / elapsed;
    let width = DEFAULT_BRUSH_PX - Math.min(4.5, speed * 2.6);

    if (event.pointerType === "pen") {
      const pressure = event.pressure > 0 ? event.pressure : 0.5;
      width *= 0.55 + pressure * 0.9;
    }

    next.w = Math.min(MAX_BRUSH_PX, Math.max(MIN_BRUSH_PX, width));
    stroke.push(next);

    if (stroke.length > 1500) {
      stroke.shift();
    }
  };

  const handlePointerMove = (
    event: ReactPointerEvent<HTMLCanvasElement>,
  ): void => {
    if (!activeStroke.current) {
      return;
    }

    event.preventDefault();

    const rect = event.currentTarget.getBoundingClientRect();
    const native = event.nativeEvent as PointerEvent & {
      getCoalescedEvents?: () => PointerEvent[];
    };
    const samples =
      typeof native.getCoalescedEvents === "function"
        ? native.getCoalescedEvents()
        : [native];

    if (samples.length === 0) {
      addSample(native, rect);
    } else {
      for (const sample of samples) {
        addSample(sample, rect);
      }
    }

    draw();
  };

  const finishStroke = (
    event: ReactPointerEvent<HTMLCanvasElement>,
  ): void => {
    const stroke = activeStroke.current;
    activeStroke.current = null;

    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Nothing to release.
    }

    if (!stroke || stroke.length === 0) {
      draw();
      return;
    }

    onChange([...strokesRef.current, stroke]);
  };

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={`Drawing area for the character ${character}. Draw with mouse, pen or finger.`}
      className="aspect-square w-full touch-none rounded-xl border border-[#ded5c4] bg-[#fffdf7] shadow-inner shadow-[#c9bda8]/30"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishStroke}
      onPointerCancel={finishStroke}
      onLostPointerCapture={() => {
        if (activeStroke.current) {
          const stroke = activeStroke.current;
          activeStroke.current = null;
          if (stroke.length > 0) {
            onChange([...strokesRef.current, stroke]);
          }
        }
      }}
      onContextMenu={(event) => event.preventDefault()}
    />
  );
}
