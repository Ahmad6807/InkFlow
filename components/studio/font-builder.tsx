"use client";

import {
  ArrowLeft,
  ArrowRight,
  Check,
  Download,
  Eraser,
  Loader2,
  Undo2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { GlyphPad } from "@/components/studio/glyph-pad";
import { api, messageOf } from "@/lib/api-client";
import { registerFontFace } from "@/lib/fonts";
import {
  GLYPH_CHARACTERS,
  GLYPH_COUNT,
  GLYPH_GROUPS,
  countDrawnGlyphs,
  validateFontName,
  type StrokeMap,
  type StrokePoint,
} from "@/lib/glyph-set";
import type { StoredFont } from "@/lib/types";

export type FontBuilderLaunch =
  | { kind: "create" }
  | { kind: "edit"; fontId: string };

interface FontBuilderProps {
  launch: FontBuilderLaunch;
  onClose: () => void;
  onSaved: (font: StoredFont) => void | Promise<void>;
}

const SAMPLE_TEXT = "The quick brown fox jumps over 13 lazy dogs!";

/**
 * Three-step font workshop: name it, draw each glyph, then compile it into a
 * real TTF on the server. Editing an existing font loads its stored strokes and
 * jumps straight to the drawing step, so nothing the user made is one-way.
 */
export function FontBuilder({ launch, onClose, onSaved }: FontBuilderProps) {
  const [step, setStep] = useState<1 | 2 | 3>(launch.kind === "edit" ? 2 : 1);
  const [name, setName] = useState("");
  const [glyphs, setGlyphs] = useState<StrokeMap>({});
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(launch.kind === "edit");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedFont, setSavedFont] = useState<StoredFont | null>(null);
  const [savedFamily, setSavedFamily] = useState<string | null>(null);
  const editFontId = launch.kind === "edit" ? launch.fontId : null;

  const activeCharacter = GLYPH_CHARACTERS[activeIndex] ?? "a";
  const activeStrokes = glyphs[activeCharacter] ?? [];
  const drawnCount = useMemo(() => countDrawnGlyphs(glyphs), [glyphs]);
  const isEditing = launch.kind === "edit";

  // Load the source strokes when editing an existing font. Each effect run owns
  // its own request; a cancelled one is ignored, and the next one (Strict Mode
  // runs effects twice in development) is allowed to finish and clear loading.
  useEffect(() => {
    if (!editFontId) {
      return;
    }

    let cancelled = false;

    void (async () => {
      try {
        const { font } = await api.getFont(editFontId);

        if (cancelled) {
          return;
        }

        setName(font.name);
        setGlyphs(font.strokes);
        setStep(2);
        setLoading(false);
      } catch (loadError) {
        if (!cancelled) {
          setError(messageOf(loadError));
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [editFontId]);

  // Keep the page behind the modal from scrolling.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape" && !saving) {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, saving]);

  const updateGlyph = (next: StrokePoint[][]): void => {
    setGlyphs((previous) => {
      const copy = { ...previous };

      if (next.length === 0) {
        delete copy[activeCharacter];
      } else {
        copy[activeCharacter] = next;
      }

      return copy;
    });
  };

  const goToName = (): void => {
    setError(null);
    setStep(1);
  };

  const goToDrawing = (): void => {
    const validated = validateFontName(name);

    if (!validated.ok) {
      setError(validated.error);
      return;
    }

    setName(validated.name);
    setError(null);
    setStep(2);
  };

  const goToReview = (): void => {
    if (drawnCount === 0) {
      setError("Draw at least one character before building the font.");
      return;
    }

    setError(null);
    setStep(3);
  };

  const buildFont = async (): Promise<void> => {
    const validated = validateFontName(name);

    if (!validated.ok) {
      setError(validated.error);
      setStep(1);
      return;
    }

    if (drawnCount === 0) {
      setError("Draw at least one character before building the font.");
      setStep(2);
      return;
    }

    setSaving(true);
    setError(null);

    try {
      const result =
        launch.kind === "edit"
          ? await api.updateFont(launch.fontId, {
              name: validated.name,
              strokes: glyphs,
            })
          : await api.createFont(validated.name, glyphs);

      setSavedFont(result.font);
      setName(result.font.name);

      try {
        const family = await registerFontFace(result.font);
        setSavedFamily(family);
      } catch {
        // The font is saved; only the in-modal sample preview is affected.
      }

      await onSaved(result.font);
    } catch (buildError) {
      setError(messageOf(buildError));
    } finally {
      setSaving(false);
    }
  };

  const close = (): void => {
    if (saving) {
      return;
    }

    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-[#2a251d]/60 p-3 backdrop-blur-sm sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          close();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="font-builder-title"
        className="mx-auto flex w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#e4dbc9] bg-[#fbf8f1] shadow-2xl shadow-[#2a251d]/30"
      >
        <header className="flex items-start justify-between gap-4 border-b border-[#e9e1d1] bg-[#f7f2e8] px-4 py-4 sm:px-6">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#8f846f]">
              {isEditing ? "Edit your font" : "Create your own font"}
            </p>
            <h2
              id="font-builder-title"
              className="mt-1 truncate font-serif text-xl font-semibold text-[#2b2620]"
            >
              {isEditing ? name || "Font workshop" : "Font workshop"}
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#8f846f]">
              <StepDot active={step === 1} done={step > 1} label="1 · Name" />
              <span className="text-[#cfc4b0]">—</span>
              <StepDot active={step === 2} done={step > 2} label="2 · Draw glyphs" />
              <span className="text-[#cfc4b0]">—</span>
              <StepDot active={step === 3} done={false} label="3 · Build" />
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            disabled={saving}
            aria-label="Close font workshop"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[#8f846f] transition-colors hover:bg-[#ebe4d6] hover:text-[#2b2620] disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="max-h-[calc(100vh-220px)] min-h-[320px] overflow-y-auto px-4 py-5 sm:px-6">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-20 text-[#8f846f]">
              <Loader2 className="h-6 w-6 animate-spin" />
              <p className="text-sm">Loading your glyphs…</p>
            </div>
          ) : error && step === 2 && drawnCount === 0 && name === "" ? (
            <div className="rounded-xl border border-[#e9c9bd] bg-[#fbeee8] p-4 text-sm text-[#8f3f2b]">
              {error}
            </div>
          ) : (
            <>
              {error ? (
                <div
                  role="alert"
                  className="mb-4 rounded-xl border border-[#e9c9bd] bg-[#fbeee8] px-3.5 py-2.5 text-[13px] leading-5 text-[#8f3f2b]"
                >
                  {error}
                </div>
              ) : null}

              {step === 1 ? (
                <div className="mx-auto max-w-md py-6">
                  <label
                    htmlFor="font-name"
                    className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#8f846f]"
                  >
                    Font name
                  </label>
                  <input
                    id="font-name"
                    value={name}
                    onChange={(event) => {
                      setName(event.target.value);
                      setError(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        goToDrawing();
                      }
                    }}
                    maxLength={40}
                    autoFocus
                    placeholder="e.g. Ahmad's Notes"
                    className="mt-2 h-11 w-full rounded-xl border border-[#d8cfbd] bg-[#fffdf7] px-3.5 text-[15px] text-[#2b2620] outline-none placeholder:text-[#b6aa93] focus:border-[#3a4a6b] focus:ring-2 focus:ring-[#3a4a6b]/15"
                  />
                  <p className="mt-2 text-xs leading-5 text-[#9a8d76]">
                    40 characters max. Letters, numbers, spaces, apostrophes,
                    dots, dashes and underscores.
                  </p>

                  <div className="mt-5 rounded-xl border border-[#e7dfcf] bg-[#f8f3e9] p-4 text-xs leading-5 text-[#7d7160]">
                    <p className="font-medium text-[#5c5345]">How this works</p>
                    <p className="mt-1">
                      Next you draw each letter on a guided canvas. When you press
                      Build, the server turns those strokes into a real TrueType
                      font, stores it in the database, and loads it into the
                      editor right away.
                    </p>
                  </div>
                </div>
              ) : null}

              {step === 2 ? (
                <div>
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm text-[#5c5345]">
                      <span className="font-semibold text-[#2b2620]">
                        {drawnCount} of {GLYPH_COUNT}
                      </span>{" "}
                      glyphs drawn
                    </p>
                    <p className="text-[11px] text-[#9a8d76]">
                      Blank characters fall back to Caveat.
                    </p>
                  </div>

                  <div className="mb-5 h-1.5 w-full overflow-hidden rounded-full bg-[#e8e0d0]">
                    <div
                      className="h-full rounded-full bg-[#3a4a6b] transition-[width] duration-200"
                      style={{ width: `${(drawnCount / GLYPH_COUNT) * 100}%` }}
                    />
                  </div>

                  <div className="grid gap-5 md:grid-cols-[minmax(0,330px)_minmax(0,1fr)]">
                    <div className="flex flex-col gap-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs text-[#8f846f]">
                          Drawing{" "}
                          <span className="ml-1 inline-grid h-7 min-w-7 place-items-center rounded-md border border-[#d8cfbd] bg-[#fffdf7] px-1.5 font-mono text-sm font-semibold text-[#2b2620]">
                            {activeCharacter}
                          </span>
                        </p>
                        <span className="text-[10.5px] text-[#9a8d76]">
                          {activeIndex + 1} / {GLYPH_COUNT}
                        </span>
                      </div>

                      <GlyphPad
                        character={activeCharacter}
                        strokes={activeStrokes}
                        onChange={updateGlyph}
                      />

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => updateGlyph(activeStrokes.slice(0, -1))}
                          disabled={activeStrokes.length === 0}
                          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[#d8cfbd] bg-[#fffdf7] text-xs font-medium text-[#5c5345] transition-colors hover:bg-[#f2ecdf] disabled:opacity-40"
                        >
                          <Undo2 className="h-3.5 w-3.5" />
                          Undo stroke
                        </button>
                        <button
                          type="button"
                          onClick={() => updateGlyph([])}
                          disabled={activeStrokes.length === 0}
                          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[#d8cfbd] bg-[#fffdf7] text-xs font-medium text-[#5c5345] transition-colors hover:bg-[#f2ecdf] disabled:opacity-40"
                        >
                          <Eraser className="h-3.5 w-3.5" />
                          Clear
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveIndex((index) => Math.max(0, index - 1))}
                          disabled={activeIndex === 0}
                          className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-[#6c6151] hover:bg-[#f1ebdd] disabled:opacity-35"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" />
                          Prev
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveIndex((index) =>
                              Math.min(GLYPH_COUNT - 1, index + 1),
                            )
                          }
                          disabled={activeIndex === GLYPH_COUNT - 1}
                          className="h-8 rounded-lg px-2 text-xs font-medium text-[#9a8d76] hover:bg-[#f1ebdd] disabled:opacity-35"
                        >
                          Skip
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveIndex((index) =>
                              Math.min(GLYPH_COUNT - 1, index + 1),
                            )
                          }
                          disabled={activeIndex === GLYPH_COUNT - 1}
                          className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-[#6c6151] hover:bg-[#f1ebdd] disabled:opacity-35"
                        >
                          Next
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <p className="text-[10.5px] leading-4 text-[#a99c84]">
                        The red line is the baseline, the blue line is x-height.
                        Keep lowercase letters between blue and red.
                      </p>
                    </div>

                    <div className="min-w-0">
                      <div className="max-h-[430px] space-y-4 overflow-y-auto pr-1">
                        {GLYPH_GROUPS.map((group) => (
                          <div key={group.label}>
                            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#a0947d]">
                              {group.label}
                            </p>
                            <div className="grid grid-cols-9 gap-1">
                              {group.characters.map((character) => {
                                const index = GLYPH_CHARACTERS.indexOf(character);
                                const isActive = character === activeCharacter;
                                const hasStrokes =
                                  (glyphs[character] ?? []).length > 0;

                                return (
                                  <button
                                    key={character}
                                    type="button"
                                    aria-pressed={isActive}
                                    onClick={() => setActiveIndex(index)}
                                    className={`relative grid h-9 place-items-center rounded-lg border text-[13px] transition-colors ${
                                      isActive
                                        ? "border-[#3a4a6b] bg-[#3a4a6b] font-semibold text-[#fdf8ec]"
                                        : hasStrokes
                                          ? "border-[#cfd6c6] bg-[#f0f4e9] text-[#39412f] hover:border-[#aab89b]"
                                          : "border-[#e2dacb] bg-[#fffdf7] text-[#6c6151] hover:border-[#c9bfa9] hover:bg-[#f6f1e6]"
                                    }`}
                                  >
                                    {character}
                                    {hasStrokes && !isActive ? (
                                      <span className="absolute right-0.5 top-0.5 h-1 w-1 rounded-full bg-[#6d8a5b]" />
                                    ) : null}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}

              {step === 3 ? (
                savedFont ? (
                  <div className="mx-auto max-w-2xl py-4">
                    <div className="flex flex-col items-center text-center">
                      <span className="grid h-12 w-12 place-items-center rounded-full bg-[#e8f0e2] text-[#4f6b3f]">
                        <Check className="h-6 w-6" />
                      </span>
                      <h3 className="mt-3 font-serif text-2xl font-semibold">
                        {isEditing ? "Changes saved" : "Your font is ready"}
                      </h3>
                      <p className="mt-1 text-sm text-[#8f846f]">
                        “{savedFont.name}” · {savedFont.glyphCount} of {GLYPH_COUNT}{" "}
                        glyphs
                      </p>
                    </div>

                    <div className="mt-6 rounded-xl border border-[#ded5c4] bg-[#fffdf7] px-5 py-5">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#a0947d]">
                        Sample
                      </p>
                      <p
                        className="mt-2 break-words text-[#22304a]"
                        style={{
                          fontFamily: savedFamily
                            ? `"${savedFamily}", "Caveat", cursive`
                            : '"Caveat", cursive',
                          fontSize: 27,
                          lineHeight: 1.65,
                          minHeight: 46,
                        }}
                      >
                        {SAMPLE_TEXT}
                      </p>
                      {!savedFamily ? (
                        <p className="mt-2 text-[11px] text-[#a3654f]">
                          The font was saved, but the sample could not load it.
                          It is still available in your font list.
                        </p>
                      ) : null}
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                      <a
                        href={savedFont.downloadUrl}
                        className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#d3c9b6] bg-[#fffdf7] px-4 text-sm font-medium text-[#4b4336] transition-colors hover:bg-[#f2ecdf]"
                      >
                        <Download className="h-4 w-4" />
                        Download .ttf
                      </a>
                      <span className="text-[11px] text-[#9a8d76]">
                        Already selected in the editor.
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="mx-auto max-w-2xl">
                    <h3 className="font-serif text-2xl font-semibold">
                      Ready to build “{name}”
                    </h3>
                    <p className="mt-1 text-sm leading-6 text-[#8f846f]">
                      Drawing quantities: <strong>{drawnCount}</strong> of{" "}
                      {GLYPH_COUNT} glyphs. Characters you left blank will use
                      Caveat when you type them.
                    </p>

                    <dl className="mt-5 divide-y divide-[#eee7d9] overflow-hidden rounded-xl border border-[#e2dacb] bg-[#fffdf7] text-sm">
                      <div className="flex items-center justify-between gap-3 px-4 py-3">
                        <dt className="text-[#8f846f]">Font name</dt>
                        <dd className="font-medium">{name}</dd>
                      </div>
                      <div className="flex items-center justify-between gap-3 px-4 py-3">
                        <dt className="text-[#8f846f]">Glyphs</dt>
                        <dd className="font-medium">
                          {drawnCount} drawn · {GLYPH_COUNT - drawnCount} fallback
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-3 px-4 py-3">
                        <dt className="text-[#8f846f]">Format</dt>
                        <dd className="font-medium">TrueType (.ttf)</dd>
                      </div>
                    </dl>

                    <p className="mt-4 text-xs leading-5 text-[#9a8d76]">
                      Building happens on the server: each stroke is expanded into
                      a filled outline, given an advance width and mapped to its
                      Unicode codepoint. The TTF is saved in the database and
                      served back to this page.
                    </p>
                  </div>
                )
              ) : null}
            </>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e9e1d1] bg-[#f7f2e8] px-4 py-3 sm:px-6">
          <p className="order-2 text-[11px] text-[#a99c84] sm:order-1">
            {step === 2
              ? "Tip: draw slowly for an even line; stroke width follows your speed."
              : step === 3 && !savedFont
                ? "You can go back and fix any letter before building."
                : ""}
          </p>

          <div className="order-1 flex w-full items-center justify-end gap-2 sm:order-2 sm:w-auto">
            {savedFont ? (
              <button
                type="button"
                onClick={close}
                className="h-10 rounded-lg bg-[#2f3a54] px-5 text-sm font-semibold text-[#fdf8ec] transition-colors hover:bg-[#263049]"
              >
                Done
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={step === 1 ? close : step === 2 ? goToName : () => setStep(2)}
                  disabled={saving}
                  className="h-10 rounded-lg border border-[#d8cfbd] bg-[#fffdf7] px-4 text-sm font-medium text-[#5c5345] transition-colors hover:bg-[#f2ecdf] disabled:opacity-40"
                >
                  {step === 1 ? "Cancel" : "Back"}
                </button>

                {step === 1 ? (
                  <button
                    type="button"
                    onClick={goToDrawing}
                    className="h-10 rounded-lg bg-[#2f3a54] px-5 text-sm font-semibold text-[#fdf8ec] transition-colors hover:bg-[#263049]"
                  >
                    Start drawing
                  </button>
                ) : step === 2 ? (
                  <button
                    type="button"
                    onClick={goToReview}
                    className="h-10 rounded-lg bg-[#2f3a54] px-5 text-sm font-semibold text-[#fdf8ec] transition-colors hover:bg-[#263049]"
                  >
                    Review &amp; save
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void buildFont()}
                    disabled={saving}
                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#2f3a54] px-5 text-sm font-semibold text-[#fdf8ec] transition-colors hover:bg-[#263049] disabled:opacity-60"
                  >
                    {saving ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Building font…
                      </>
                    ) : (
                      <>Build font</>
                    )}
                  </button>
                )}
              </>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}

function StepDot({
  active,
  done,
  label,
}: {
  active: boolean;
  done: boolean;
  label: string;
}) {
  return (
    <span
      className={
        active
          ? "font-semibold text-[#3a4a6b]"
          : done
            ? "text-[#6d8a5b]"
            : "text-[#a99c84]"
      }
    >
      {label}
    </span>
  );
}
