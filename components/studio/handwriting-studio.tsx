"use client";

import {
  Check,
  Download,
  FileText,
  Loader2,
  LogOut,
  Pencil,
  PenLine,
  Plus,
  Save,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { DocumentsPanel } from "@/components/studio/documents-panel";
import {
  FontBuilder,
  type FontBuilderLaunch,
} from "@/components/studio/font-builder";
import { PaperPreview } from "@/components/studio/paper-preview";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { api, messageOf } from "@/lib/api-client";
import { downloadPaperPdf } from "@/lib/export-pdf";
import type { EditorPageLayout } from "@/lib/editor-page";
import { downloadPaperPng } from "@/lib/export-png";
import {
  DRAWN_SPACING,
  LETTER_GAP_RANGE,
  WORD_GAP_RANGE,
  clampLetterGap,
  clampWordGap,
  defaultSpacingFor,
} from "@/lib/font-spacing";
import {
  BUNDLED_FONTS,
  DEFAULT_FONT_KEY,
  installCustomFontFaces,
  registerFontFace,
} from "@/lib/fonts";
import {
  hasRichContent,
  htmlToPlainText,
  titleFromHtml,
} from "@/lib/rich-text";
import {
  DEFAULT_SETTINGS,
  FONT_SIZE_RANGE,
  INK_COLORS,
  LINE_HEIGHT_RANGE,
  PAPER_STYLES,
} from "@/lib/settings";
import type {
  DocumentSummary,
  FontOption,
  PaperStyle,
  StoredFont,
} from "@/lib/types";

// ProseMirror creates a few runtime-only ids; loading the editor on the client
// keeps the page prerenderable and avoids the editor mounting twice.
const RichEditor = dynamic(
  () =>
    import("@/components/studio/rich-editor").then((module) => module.RichEditor),
  {
    ssr: false,
    loading: () => (
      <div className="grid min-h-[260px] place-items-center text-xs text-[var(--muted)]">
        Loading editor…
      </div>
    ),
  },
);

interface Notice {
  type: "success" | "error" | "info";
  message: string;
}

const PREVIEW_DEBOUNCE_MS = 80;

interface HandwritingStudioProps {
  user: { id: string; name: string; email: string };
}

/**
 * The whole single-page app: composition, style controls, live paper, export,
 * saved pages and the font workshop. Data comes from the route handlers in
 * app/api/** and is persisted by Prisma in prisma/dev.db for the signed-in
 * account.
 */
export function HandwritingStudio({ user }: HandwritingStudioProps) {
  const router = useRouter();
  const [content, setContent] = useState("");
  const [previewHtml, setPreviewHtml] = useState("");
  const [pageLayout, setPageLayout] = useState<EditorPageLayout | null>(null);
  const [plainText, setPlainText] = useState("");
  const [editorRevision, setEditorRevision] = useState(0);
  const paperRef = useRef<HTMLDivElement | null>(null);
  const [title, setTitle] = useState("");
  const [activeDocumentId, setActiveDocumentId] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);

  const [fonts, setFonts] = useState<StoredFont[]>([]);
  const [customFamilies, setCustomFamilies] = useState<Record<string, string>>({});
  const [fontKey, setFontKey] = useState(DEFAULT_FONT_KEY);

  // Spacer sliders for the active custom font (em).
  const [spacerLetter, setSpacerLetter] = useState(DRAWN_SPACING.letterGap);
  const [spacerWord, setSpacerWord] = useState(DRAWN_SPACING.wordGap);
  const spacingTimer = useRef<number | null>(null);
  // The newest Spacer values the user asked for, until the server confirms.
  const pendingSpacing = useRef<{
    id: string;
    letterGap: number;
    wordGap: number;
  } | null>(null);

  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const [fontSize, setFontSize] = useState(DEFAULT_SETTINGS.fontSize);
  const [lineHeight, setLineHeight] = useState(DEFAULT_SETTINGS.lineHeight);
  const [inkColor, setInkColor] = useState(DEFAULT_SETTINGS.inkColor);
  const [paperStyle, setPaperStyle] = useState<PaperStyle>(
    DEFAULT_SETTINGS.paperStyle,
  );

  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [pdfExporting, setPdfExporting] = useState(false);
  const [builder, setBuilder] = useState<FontBuilderLaunch | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);

  const showNotice = useCallback((type: Notice["type"], message: string) => {
    setNotice({ type, message });
  }, []);

  useEffect(() => {
    if (!notice) {
      return;
    }

    const timer = window.setTimeout(() => setNotice(null), 4800);

    return () => window.clearTimeout(timer);
  }, [notice]);

  // The tools are a modal drawer. Lock the page behind it and let Escape close
  // it, on both desktop and mobile.
  useEffect(() => {
    if (!panelOpen) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setPanelOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [panelOpen]);

  // Live preview is debounced briefly so fast typing stays smooth on long text.
  useEffect(() => {
    const timer = window.setTimeout(
      () => setPreviewHtml(content),
      PREVIEW_DEBOUNCE_MS,
    );

    return () => window.clearTimeout(timer);
  }, [content]);

  const handleEditorChange = useCallback((html: string): void => {
    setContent(html);
    setPlainText(htmlToPlainText(html));
  }, []);

  const refreshDocuments = useCallback(async () => {
    const result = await api.listDocuments();
    setDocuments(result.documents);
  }, []);

  const adoptFont = useCallback(async (font: StoredFont): Promise<string | null> => {
    try {
      const family = await registerFontFace(font);
      setCustomFamilies((previous) => ({ ...previous, [font.id]: family }));
      return family;
    } catch {
      showNotice(
        "error",
        `“${font.name}” could not be loaded. The preview is using Caveat instead.`,
      );
      return null;
    }
  }, [showNotice]);

  // Saves the Spacer after the slider stops moving. A drawn font is rebuilt on
  // the server with the new gaps; an uploaded font only stores the numbers.
  const queueSpacingSave = useCallback(
    (id: string, next: { letterGap: number; wordGap: number }): void => {
      if (spacingTimer.current !== null) {
        window.clearTimeout(spacingTimer.current);
      }

      spacingTimer.current = window.setTimeout(() => {
        spacingTimer.current = null;

        void (async () => {
          try {
            const { font: updated } = await api.updateFont(id, next);

            setFonts((previous) =>
              previous.map((item) => (item.id === updated.id ? updated : item)),
            );

            if (updated.source === "drawn") {
              await adoptFont(updated);
            }
          } catch (error) {
            pendingSpacing.current = null;
            showNotice("error", messageOf(error));
          }
        })();
      }, 450);
    },
    [adoptFont, showNotice],
  );

  useEffect(() => {
    return () => {
      if (spacingTimer.current !== null) {
        window.clearTimeout(spacingTimer.current);
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const [fontResult, documentResult] = await Promise.all([
          api.listFonts(),
          api.listDocuments(),
        ]);

        if (cancelled) {
          return;
        }

        setFonts(fontResult.fonts);
        setDocuments(documentResult.documents);

        const { families, failed } = await installCustomFontFaces(
          fontResult.fonts,
        );

        if (cancelled) {
          return;
        }

        setCustomFamilies(families);

        if (failed > 0) {
          showNotice(
            "error",
            `${failed} saved font${failed === 1 ? "" : "s"} could not be loaded. Affected pages fall back to Caveat.`,
          );
        }
      } catch (error) {
        if (!cancelled) {
          showNotice("error", messageOf(error));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [showNotice]);

  const fontOptions = useMemo<FontOption[]>(() => {
    const bundled: FontOption[] = BUNDLED_FONTS.map((font) => ({
      key: `bundled:${font.id}`,
      label: font.name,
      family: font.family,
      kind: "bundled",
      note: font.note,
    }));

    const custom: FontOption[] = fonts.map((font) => ({
      key: `custom:${font.id}`,
      label: font.name,
      family: customFamilies[font.id] ?? "Caveat",
      kind: "custom",
      id: font.id,
    }));

    return [...bundled, ...custom];
  }, [fonts, customFamilies]);

  const activeKey = fontOptions.some((option) => option.key === fontKey)
    ? fontKey
    : DEFAULT_FONT_KEY;

  const activeFont =
    fontOptions.find((option) => option.key === activeKey) ?? fontOptions[0];

  const activeCustomFont =
    activeFont?.kind === "custom" && activeFont.id
      ? fonts.find((font) => font.id === activeFont.id)
      : undefined;

  const activeCustomFontId = activeCustomFont?.id ?? null;

  // Load the sliders from the active font. A font list that is older than the
  // newest slider move (a save still on its way) never pulls a slider back.
  useEffect(() => {
    const font = fonts.find((item) => item.id === activeCustomFontId);

    if (!font) {
      return;
    }

    const pending = pendingSpacing.current;

    if (
      pending &&
      pending.id === font.id &&
      (pending.letterGap !== font.letterGap || pending.wordGap !== font.wordGap)
    ) {
      return;
    }

    setSpacerLetter(font.letterGap);
    setSpacerWord(font.wordGap);
  }, [activeCustomFontId, fonts]);

  // CSS Spacer applies to uploaded fonts only; a drawn font has its gaps baked in.
  const activeSpacing =
    activeCustomFont?.source === "uploaded"
      ? { letterGap: spacerLetter, wordGap: spacerWord }
      : null;

  const handleSpacerChange = (patch: {
    letterGap?: number;
    wordGap?: number;
  }): void => {
    if (!activeCustomFontId) {
      return;
    }

    const nextLetter = clampLetterGap(patch.letterGap ?? spacerLetter, spacerLetter);
    const nextWord = clampWordGap(patch.wordGap ?? spacerWord, spacerWord);

    setSpacerLetter(nextLetter);
    setSpacerWord(nextWord);
    pendingSpacing.current = {
      id: activeCustomFontId,
      letterGap: nextLetter,
      wordGap: nextWord,
    };
    queueSpacingSave(activeCustomFontId, {
      letterGap: nextLetter,
      wordGap: nextWord,
    });
  };

  const familyPending =
    activeFont?.kind === "custom" &&
    Boolean(activeFont.id) &&
    !customFamilies[activeFont.id as string];

  const hasContent = hasRichContent(content);

    const handleNewPage = (): void => {
    setContent("");
    setPreviewHtml("");
    setPageLayout(null);
    setPlainText("");
    setTitle("");
    setActiveDocumentId(null);
    setEditorRevision((revision) => revision + 1);
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();

    if (!hasContent) {
      showNotice("error", "Write something before saving the page.");
      return;
    }

    setSaving(true);

    const payload = {
      title,
      content,
      fontId:
        activeFont?.kind === "custom" && activeFont.id ? activeFont.id : null,
      fontName: activeFont?.label ?? null,
      fontSize,
      lineHeight,
      inkColor,
      paperStyle,
    };

    try {
      const result = activeDocumentId
        ? await api.updateDocument(activeDocumentId, payload)
        : await api.createDocument(payload);

      setActiveDocumentId(result.document.id);
      setTitle(result.document.title);
      await refreshDocuments();
      showNotice(
        "success",
        activeDocumentId ? "Page updated." : "Page saved to your library.",
      );
    } catch (error) {
      showNotice("error", messageOf(error));
    } finally {
      setSaving(false);
    }
  };

  const handleOpenDocument = async (id: string): Promise<void> => {
    if (openingId) {
      return;
    }

    setOpeningId(id);

    try {
      const { document } = await api.getDocument(id);

      setActiveDocumentId(document.id);
      setContent(document.content);
      setPreviewHtml(document.content);
      setPageLayout(null);
      setPlainText(htmlToPlainText(document.content));
      setEditorRevision((revision) => revision + 1);
      setTitle(document.title);
      setFontSize(document.fontSize);
      setLineHeight(document.lineHeight);
      setInkColor(document.inkColor);
      setPaperStyle(document.paperStyle);

      if (document.fontId) {
        const match = fonts.find((font) => font.id === document.fontId);

        if (match) {
          setFontKey(`custom:${match.id}`);

          if (!customFamilies[match.id]) {
            await adoptFont(match);
          }
        } else {
          setFontKey(DEFAULT_FONT_KEY);
          showNotice(
            "info",
            `“${document.fontName ?? "That font"}” was deleted, so this page now uses Caveat.`,
          );
        }
      } else {
        setFontKey(DEFAULT_FONT_KEY);
      }

      showNotice("success", `Opened “${document.title}”.`);
      setPanelOpen(false);
    } catch (error) {
      showNotice("error", messageOf(error));
    } finally {
      setOpeningId(null);
    }
  };

  const handleDeleteDocument = async (document: DocumentSummary): Promise<void> => {
    const confirmed = window.confirm(
      `Delete “${document.title}”? This cannot be undone.`,
    );

    if (!confirmed) {
      return;
    }

    try {
      await api.deleteDocument(document.id);
      await refreshDocuments();

      if (activeDocumentId === document.id) {
        setActiveDocumentId(null);
      }

      showNotice("success", "Page deleted.");
    } catch (error) {
      showNotice("error", messageOf(error));
    }
  };

  const handleFontSaved = async (font: StoredFont): Promise<void> => {
    const family = await adoptFont(font);

    setFonts((previous) => [font, ...previous.filter((item) => item.id !== font.id)]);
    setSpacerLetter(font.letterGap);
    setSpacerWord(font.wordGap);

    if (family) {
      setFontKey(`custom:${font.id}`);
    }

    try {
      await refreshDocuments();
    } catch {
      // The font itself is saved; the list refreshes on the next action.
    }
  };

  const handleDeleteFont = async (font: StoredFont): Promise<void> => {
    const confirmed = window.confirm(
      `Delete the font “${font.name}”? Pages using it will fall back to Caveat. This cannot be undone.`,
    );

    if (!confirmed) {
      return;
    }

    try {
      await api.deleteFont(font.id);
      setFonts((previous) => previous.filter((item) => item.id !== font.id));
      setCustomFamilies((previous) => {
        const copy = { ...previous };
        delete copy[font.id];
        return copy;
      });

      if (activeFont?.id === font.id) {
        setFontKey(DEFAULT_FONT_KEY);
      }

      await refreshDocuments();
      showNotice("success", `“${font.name}” deleted.`);
    } catch (error) {
      showNotice("error", messageOf(error));
    }
  };

  const handleSignOut = async (): Promise<void> => {
    setSigningOut(true);

    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });

      if (!response.ok) {
        throw new Error("Sign out failed.");
      }

      // The server page no longer sees a session and swaps to the auth screen.
      router.refresh();
    } catch {
      setSigningOut(false);
      showNotice("error", "You could not be signed out. Try again.");
    }
  };

  const handleExport = async (): Promise<void> => {
    if (!hasContent) {
      showNotice("error", "There is nothing to export yet — type some text first.");
      return;
    }

    const paperElement = paperRef.current;

    if (!paperElement) {
      showNotice("error", "The page is still rendering. Try again in a moment.");
      return;
    }

    setExporting(true);

    try {
      const exportName = title.trim() || titleFromHtml(content, "handwriting");

      await downloadPaperPng(paperElement, exportName);

      showNotice("success", "PNG downloaded.");
    } catch (error) {
      showNotice("error", messageOf(error));
    } finally {
      setExporting(false);
    }
  };

  const handleExportPdf = async (): Promise<void> => {
    if (!hasContent) {
      showNotice("error", "There is nothing to export yet — type some text first.");
      return;
    }

    const paperElement = paperRef.current;

    if (!paperElement) {
      showNotice("error", "The page is still rendering. Try again in a moment.");
      return;
    }

    setPdfExporting(true);

    try {
      const exportName = title.trim() || titleFromHtml(content, "handwriting");

      await downloadPaperPdf(paperElement, exportName);

      showNotice("success", "PDF downloaded.");
    } catch (error) {
      showNotice("error", messageOf(error));
    } finally {
      setPdfExporting(false);
    }
  };

  const initials = user.name
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--text)]">
      <header className="app-header">
        <div className="app-header-inner">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="brand-mark" aria-hidden>
              <PenLine className="h-[17px] w-[17px]" />
            </span>
            <div className="min-w-0">
              <p className="brand-name truncate">Handwritten</p>
              <p className="brand-tagline hidden truncate sm:block">
                Type it. Watch it become handwriting.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => setPanelOpen(true)}
              aria-label="Open studio tools"
              aria-expanded={panelOpen}
              aria-controls="studio-tools"
              title="Styles, save and saved pages"
              className="ui-btn ui-btn-primary"
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span className="hidden sm:inline">Tools</span>
            </button>
          </div>
        </div>
      </header>

      <main className="studio-grid">
        {/* Compose --------------------------------------------------------- */}
        <section className="studio-pane" aria-label="Your text">
          <div className="pane-head">
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="pane-title">
                <FileText className="h-4 w-4 text-[var(--muted)]" />
                Your text
              </h2>
              {activeDocumentId ? (
                <span className="ui-chip hidden sm:inline-flex">
                  <Check className="h-3 w-3" />
                  Saved page
                </span>
              ) : null}
            </div>
            <span className="pane-meta px-1">
              {plainText.length.toLocaleString()} chars
            </span>
          </div>

          <div className="min-h-0 flex-1">
            <RichEditor
              key={editorRevision}
              initialContent={content}
              fonts={fontOptions}
              baseFamily={activeFont?.family ?? "Caveat"}
              baseFontSize={fontSize}
              baseLineHeight={lineHeight}
              inkColor={inkColor}
              spacing={activeSpacing}
              onChange={handleEditorChange}
              onNotice={(message, type) => showNotice(type ?? "info", message)}
              onPageLayout={setPageLayout}
            />
          </div>
        </section>

        {/* Paper ----------------------------------------------------------- */}
        <section
          className="studio-pane bg-[var(--desk)]"
          aria-label="Live preview"
        >
          <div className="pane-head bg-[var(--surface)]">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--success)]"
                aria-hidden
              />
              <h2 className="pane-title">Preview</h2>
              <span className="hidden truncate text-[11.5px] text-[var(--muted)] sm:inline">
                {activeFont?.label ?? "Caveat"} ·{" "}
                {PAPER_STYLES.find((style) => style.value === paperStyle)?.label}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleExportPdf()}
                disabled={pdfExporting || !hasContent}
                title={!hasContent ? "Type something first" : "Download as an A4 PDF"}
                aria-label="Download PDF"
                className="ui-btn"
              >
                {pdfExporting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FileText className="h-4 w-4" />
                )}
                <span className="hidden sm:inline">
                  {pdfExporting ? "Rendering…" : "PDF"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleExport()}
                disabled={exporting || !hasContent}
                title={!hasContent ? "Type something first" : "Download this page as a PNG"}
                aria-label="Download PNG"
                className="ui-btn"
              >
                {exporting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                <span className="hidden sm:inline">
                  {exporting ? "Rendering…" : "PNG"}
                </span>
              </button>
            </div>
          </div>

          <div className="desk-texture min-h-0 flex-1 overflow-auto p-3 sm:p-6">
            <div className="mx-auto w-full max-w-[760px]">
              <PaperPreview
                html={previewHtml}
                paperRef={paperRef}
                fontFamily={activeFont?.family ?? "Caveat"}
                fontSize={fontSize}
                lineHeight={lineHeight}
                inkColor={inkColor}
                paperStyle={paperStyle}
                spacing={activeSpacing}
                layout={pageLayout}
              />
            </div>
          </div>
        </section>
      </main>

      {panelOpen ? (
        <div
          aria-hidden
          onClick={() => setPanelOpen(false)}
          className="scrim"
        />
      ) : null}

      <aside
        id="studio-tools"
        aria-label="Studio tools"
        aria-hidden={!panelOpen}
        inert={!panelOpen}
        data-open={panelOpen}
        className="drawer"
      >
        <div className="drawer-head">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--muted)]">
              Handwritten
            </p>
            <h2 className="drawer-title">Studio tools</h2>
          </div>
          <button
            type="button"
            onClick={() => setPanelOpen(false)}
            aria-label="Close studio tools"
            className="icon-btn icon-btn-bordered rounded-full"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="drawer-body">
          {/* Account ---------------------------------------------------- */}
          <div className="panel-section">
            <div className="panel-row">
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  aria-hidden
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--accent)] text-[11px] font-semibold text-[var(--accent-contrast)]"
                >
                  {initials}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold">{user.name}</p>
                  <p className="truncate text-[11.5px] text-[var(--muted)]">
                    {user.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={signingOut}
                className="ui-btn"
              >
                {signingOut ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <LogOut className="h-3.5 w-3.5" />
                )}
                <span className="hidden sm:inline">Sign out</span>
                <span className="sr-only sm:hidden">Sign out</span>
              </button>
            </div>
          </div>

          {/* Handwriting ------------------------------------------------- */}
          <div className="panel-section">
            <div className="panel-section-head">
              <h3 className="panel-section-title">Handwriting</h3>
              <button
                type="button"
                onClick={() => setBuilder({ kind: "create" })}
                className="text-[11.5px] font-semibold text-[var(--text-soft)] underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--text)]"
              >
                New font
              </button>
            </div>

            <div className="panel-stack">
              <div>
                <label htmlFor="font-picker" className="ui-label">
                  Font
                </label>
                <div className="mt-1.5 flex gap-2">
                  <select
                    id="font-picker"
                    value={activeKey}
                    onChange={(event) => setFontKey(event.target.value)}
                    className="ui-field"
                  >
                    <optgroup label="Handwriting fonts">
                      {BUNDLED_FONTS.map((font) => (
                        <option key={font.id} value={`bundled:${font.id}`}>
                          {font.name}
                        </option>
                      ))}
                    </optgroup>
                    {fonts.length > 0 ? (
                      <optgroup label="Your fonts">
                        {fonts.map((font) => (
                          <option key={font.id} value={`custom:${font.id}`}>
                            {font.name}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                  </select>
                  <button
                    type="button"
                    onClick={() => setBuilder({ kind: "create" })}
                    aria-label="Create your own font"
                    title="Create your own font"
                    className="icon-btn icon-btn-bordered"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
                <p className="mt-1.5 ui-help">
                  {familyPending
                    ? "Loading your font…"
                    : activeFont?.note ?? "A font you drew by hand."}
                </p>

                {activeCustomFont ? (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setBuilder({ kind: "edit", fontId: activeCustomFont.id })
                      }
                      className="ui-btn h-8 px-2.5 text-[11.5px]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit font
                    </button>
                    <a
                      href={activeCustomFont.downloadUrl}
                      download
                      className="ui-btn h-8 px-2.5 text-[11.5px]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download .{activeCustomFont.format}
                    </a>
                  </div>
                ) : null}

                {activeCustomFont ? (
                  <div className="mt-2.5 rounded-[var(--radius)] border border-[var(--border-subtle)] p-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="ui-label">Spacer</span>
                      <button
                        type="button"
                        onClick={() => {
                          const defaults = defaultSpacingFor(activeCustomFont.source);
                          handleSpacerChange({
                            letterGap: defaults.letterGap,
                            wordGap: defaults.wordGap,
                          });
                        }}
                        className="text-[10.5px] font-medium text-[var(--text-soft)] underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--text)]"
                      >
                        Reset
                      </button>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-3">
                      <div>
                        <div className="flex items-baseline justify-between gap-1">
                          <label
                            htmlFor="spacer-letter-gap"
                            className="text-[11px] text-[var(--text-soft)]"
                          >
                            Letter gap
                          </label>
                          <span className="text-[11px] tabular-nums text-[var(--muted)]">
                            {spacerLetter.toFixed(2)} em
                          </span>
                        </div>
                        <input
                          id="spacer-letter-gap"
                          type="range"
                          min={LETTER_GAP_RANGE.min}
                          max={LETTER_GAP_RANGE.max}
                          step={LETTER_GAP_RANGE.step}
                          value={spacerLetter}
                          onChange={(event) =>
                            handleSpacerChange({
                              letterGap: Number(event.target.value),
                            })
                          }
                          className="ink-range mt-2"
                        />
                      </div>
                      <div>
                        <div className="flex items-baseline justify-between gap-1">
                          <label
                            htmlFor="spacer-word-gap"
                            className="text-[11px] text-[var(--text-soft)]"
                          >
                            Word gap
                          </label>
                          <span className="text-[11px] tabular-nums text-[var(--muted)]">
                            {spacerWord.toFixed(2)} em
                          </span>
                        </div>
                        <input
                          id="spacer-word-gap"
                          type="range"
                          min={WORD_GAP_RANGE.min}
                          max={WORD_GAP_RANGE.max}
                          step={WORD_GAP_RANGE.step}
                          value={spacerWord}
                          onChange={(event) =>
                            handleSpacerChange({
                              wordGap: Number(event.target.value),
                            })
                          }
                          className="ink-range mt-2"
                        />
                      </div>
                    </div>
                    <p className="mt-1.5 ui-help">
                      Moves letters closer or further apart inside a word. The
                      word space stays open.
                    </p>
                  </div>
                ) : null}
              </div>

              {fonts.length > 0 ? (
                <div className="rounded-[var(--radius)] border border-[var(--border-subtle)]">
                  <p className="border-b border-[var(--border-subtle)] px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.13em] text-[var(--muted)]">
                    Your fonts
                  </p>
                  <ul className="max-h-40 divide-y divide-[var(--border-subtle)] overflow-y-auto">
                    {fonts.map((font) => (
                      <li key={font.id} className="flex items-center gap-0.5 px-2 py-1.5">
                        <span className="min-w-0 flex-1 truncate pl-1 text-[12.5px] font-medium">
                          {font.name}
                        </span>
                        <span className="shrink-0 pr-1 text-[10.5px] text-[var(--muted)]">
                          {font.glyphCount} glyphs
                        </span>
                        <button
                          type="button"
                          onClick={() => setBuilder({ kind: "edit", fontId: font.id })}
                          aria-label={`Edit ${font.name}`}
                          title="Edit glyphs"
                          className="icon-btn h-8 w-8 rounded-md"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <a
                          href={font.downloadUrl}
                          download
                          aria-label={`Download ${font.name} as TTF`}
                          title="Download .ttf"
                          className="icon-btn h-8 w-8 rounded-md"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleDeleteFont(font)}
                          aria-label={`Delete ${font.name}`}
                          title="Delete font"
                          className="icon-btn icon-btn-danger h-8 w-8 rounded-md"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex items-baseline justify-between gap-1">
                    <label htmlFor="font-size" className="ui-label">
                      Size
                    </label>
                    <span className="text-[11.5px] tabular-nums text-[var(--text-soft)]">
                      {fontSize}px
                    </span>
                  </div>
                  <input
                    id="font-size"
                    type="range"
                    min={FONT_SIZE_RANGE.min}
                    max={FONT_SIZE_RANGE.max}
                    step={1}
                    value={fontSize}
                    onChange={(event) => setFontSize(Number(event.target.value))}
                    className="ink-range mt-2"
                  />
                </div>

                <div>
                  <div className="flex items-baseline justify-between gap-1">
                    <label htmlFor="line-height" className="ui-label">
                      Line gap
                    </label>
                    <span className="text-[11.5px] tabular-nums text-[var(--text-soft)]">
                      {lineHeight.toFixed(1)}×
                    </span>
                  </div>
                  <input
                    id="line-height"
                    type="range"
                    min={LINE_HEIGHT_RANGE.min}
                    max={LINE_HEIGHT_RANGE.max}
                    step={0.1}
                    value={lineHeight}
                    onChange={(event) => setLineHeight(Number(event.target.value))}
                    className="ink-range mt-2"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="ui-label">Ink</span>
                  <span className="font-mono text-[10.5px] uppercase text-[var(--muted)]">
                    {inkColor}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {INK_COLORS.map((color) => {
                    const isActive =
                      inkColor.toLowerCase() === color.value.toLowerCase();

                    return (
                      <button
                        key={color.value}
                        type="button"
                        onClick={() => setInkColor(color.value)}
                        aria-label={`${color.label} ink`}
                        aria-pressed={isActive}
                        title={color.label}
                        style={{
                          backgroundColor: color.value,
                          boxShadow: isActive
                            ? "0 0 0 2px var(--surface), 0 0 0 4px var(--accent)"
                            : "inset 0 0 0 1px rgba(0,0,0,0.12)",
                        }}
                        className="h-7 w-7 rounded-full transition-transform hover:scale-105"
                      />
                    );
                  })}
                  <label
                    title="Custom ink colour"
                    className="relative grid h-7 w-7 place-items-center overflow-hidden rounded-full border border-dashed border-[var(--border-strong)] text-[var(--muted)]"
                  >
                    <Plus className="h-3 w-3" />
                    <input
                      type="color"
                      value={inkColor}
                      onChange={(event) => setInkColor(event.target.value)}
                      aria-label="Custom ink colour"
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    />
                  </label>
                </div>
              </div>

              <div>
                <span className="ui-label">Paper</span>
                <div
                  role="group"
                  aria-label="Paper style"
                  className="ui-seg mt-1.5"
                >
                  {PAPER_STYLES.map((style) => (
                    <button
                      key={style.value}
                      type="button"
                      onClick={() => setPaperStyle(style.value)}
                      aria-pressed={paperStyle === style.value}
                      className="ui-seg-btn"
                    >
                      {style.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Page -------------------------------------------------------- */}
          <form
            onSubmit={(event) => void handleSave(event)}
            className="panel-section"
          >
            <div className="panel-section-head">
              <h3 className="panel-section-title">Page</h3>
              <button
                type="button"
                onClick={handleNewPage}
                className="text-[11.5px] font-semibold text-[var(--text-soft)] underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--text)]"
              >
                New page
              </button>
            </div>

            <label htmlFor="page-title" className="ui-label">
              Title
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="page-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={120}
                placeholder="Untitled note"
                className="ui-field"
              />
              <button
                type="submit"
                disabled={saving || !hasContent}
                title={!hasContent ? "Type something first" : undefined}
                className="ui-btn ui-btn-primary px-3.5"
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                {activeDocumentId ? "Update" : "Save"}
              </button>
            </div>
            <p className="mt-2 ui-help">
              {!hasContent
                ? "Type something to save."
                : activeDocumentId
                  ? "Saving updates this page."
                  : "Text, font and style are saved together."}
            </p>
          </form>

          {/* Library ---------------------------------------------------- */}
          <div className="panel-section">
            <DocumentsPanel
              documents={documents}
              activeId={activeDocumentId}
              loading={loading}
              openingId={openingId}
              fontIds={fonts.map((font) => font.id)}
              onOpen={(id) => void handleOpenDocument(id)}
              onDelete={(document) => void handleDeleteDocument(document)}
            />
          </div>
        </div>
      </aside>

      {builder ? (
        <FontBuilder
          key={builder.kind === "edit" ? builder.fontId : "new-font"}
          launch={builder}
          onClose={() => setBuilder(null)}
          onSaved={handleFontSaved}
        />
      ) : null}

      {notice ? (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 bottom-5 z-[60] flex justify-center px-4"
        >
          <div
            className={`rise-in pointer-events-auto max-w-md rounded-[var(--radius)] border px-3.5 py-2.5 text-[13px] font-medium shadow-lg ${
              notice.type === "error"
                ? "border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--danger)]"
                : "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-contrast)]"
            }`}
          >
            {notice.message}
          </div>
        </div>
      ) : null}
    </div>
  );
}
