"use client";

import {
  Download,
  FileText,
  Loader2,
  LogOut,
  Pencil,
  PenLine,
  Plus,
  Save,
  Settings2,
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
import { downloadPaperPng } from "@/lib/export-png";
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
      <div className="grid min-h-[260px] place-items-center text-xs text-[#a99c84]">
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
  const [plainText, setPlainText] = useState("");
  const [editorRevision, setEditorRevision] = useState(0);
  const paperRef = useRef<HTMLDivElement | null>(null);
  const [title, setTitle] = useState("");
  const [activeDocumentId, setActiveDocumentId] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);

  const [fonts, setFonts] = useState<StoredFont[]>([]);
  const [customFamilies, setCustomFamilies] = useState<Record<string, string>>({});
  const [fontKey, setFontKey] = useState(DEFAULT_FONT_KEY);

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

  const familyPending =
    activeFont?.kind === "custom" &&
    Boolean(activeFont.id) &&
    !customFamilies[activeFont.id as string];

  const hasContent = hasRichContent(content);

  const handleNewPage = (): void => {
    setContent("");
    setPreviewHtml("");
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
      const exportName =
        title.trim() || titleFromHtml(content, "handwriting");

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
      const exportName =
        title.trim() || titleFromHtml(content, "handwriting");

      await downloadPaperPdf(paperElement, exportName);

      showNotice("success", "PDF downloaded.");
    } catch (error) {
      showNotice("error", messageOf(error));
    } finally {
      setPdfExporting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f2eee5] text-[#2b2620]">
      <header className="sticky top-0 z-30 border-b border-[#e2dacb] bg-[#f7f3ea]/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1560px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#2f3a54] text-[#fdf8ec] shadow-sm">
              <PenLine className="h-5 w-5" />
            </span>
            <div>
              <p className="font-serif text-xl font-semibold leading-none tracking-tight">
                Handwritten
              </p>
              <p className="mt-1 text-[11px] text-[#8a7f6c]">
                Type it. Watch it become handwriting.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPanelOpen(true)}
              aria-label="Open studio tools"
              aria-expanded={panelOpen}
              aria-controls="studio-tools"
              title="Styles, save and saved pages"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-sm transition-colors hover:bg-[var(--surface-muted)]"
            >
              <Settings2 className="h-[18px] w-[18px]" />
            </button>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-[1560px] gap-4 px-4 py-4 sm:px-6 lg:grid-cols-2 lg:items-stretch lg:py-5">
        <div className="flex min-w-0 flex-col">
          {/* Compose ------------------------------------------------------- */}
          <section className="flex h-[68vh] min-h-[430px] flex-col rounded-2xl border border-[#e0d8c7] bg-[#fbf8f1] shadow-[0_1px_2px_rgba(61,48,28,0.06)] lg:h-[calc(100vh-104px)]">
            <div className="flex items-center justify-between gap-2 border-b border-[#eee7d9] px-4 py-3">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-[#8a7f6c]" />
                <h2 className="text-sm font-semibold">Your text</h2>
              </div>
              {activeDocumentId ? (
                <span className="rounded-full bg-[#efe8d9] px-2 py-0.5 text-[10px] font-medium text-[#7c6f58]">
                  Editing saved page
                </span>
              ) : null}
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
                onChange={handleEditorChange}
                onNotice={(message, type) =>
                  showNotice(type ?? "info", message)
                }
              />
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-[#eee7d9] px-4 py-2 text-[11px] text-[#8a7f6c]">
              <span>Formatting shows up live on the paper →</span>
              <span>{plainText.length.toLocaleString()} chars</span>
            </div>
          </section>
        </div>

        {panelOpen ? (
          <button
            type="button"
            aria-label="Close studio tools"
            onClick={() => setPanelOpen(false)}
            className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px]"
          />
        ) : null}

        <aside
          id="studio-tools"
          aria-label="Studio tools"
          aria-hidden={!panelOpen}
          inert={!panelOpen}
          className={`fixed inset-y-0 right-0 z-50 flex w-full max-w-[440px] flex-col border-l border-[#e0d8c7] bg-[#fbf8f1] shadow-2xl transition-transform duration-300 ease-out ${
            panelOpen ? "translate-x-0" : "pointer-events-none translate-x-full"
          }`}
        >
          <div className="flex items-center justify-between gap-3 border-b border-[#eee7d9] px-4 py-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#8a7f6c]">
                Handwritten
              </p>
              <h2 className="text-base font-semibold">Studio tools</h2>
            </div>
            <button
              type="button"
              onClick={() => setPanelOpen(false)}
              aria-label="Close studio tools"
              className="grid h-9 w-9 place-items-center rounded-full border border-[#e0d8c7] bg-[#fffdf7] text-[#5c5345] hover:bg-[#f1ebdd]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="space-y-4 p-4">
              <div className="flex items-center gap-2 rounded-xl border border-[#e0d8c7] bg-[#f8f4ea] p-2">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#2f3a54] text-[11px] font-semibold uppercase text-[#fdf8ec]">
                  {user.name
                    .split(/\s+/)
                    .map((part) => part[0])
                    .join("")
                    .slice(0, 2)
                    .toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold">{user.name}</p>
                  <p className="truncate text-[10px] text-[#8a7f6c]">
                    {user.email}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  disabled={signingOut}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#ddd4c2] bg-[#fffdf7] px-2.5 text-[11px] font-medium text-[#5c5345] hover:bg-[#f1ebdd] disabled:opacity-50"
                >
                  {signingOut ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <LogOut className="h-3.5 w-3.5" />
                  )}
                  Sign out
                </button>
              </div>

              <button
                type="button"
                onClick={() => setBuilder({ kind: "create" })}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#2f3a54] px-4 text-sm font-medium text-[#fdf8ec] shadow-sm transition-colors hover:bg-[#263049]"
              >
                <Pencil className="h-4 w-4" />
                Create your own font
              </button>

          {/* Style -------------------------------------------------------- */}
          <section className="rounded-2xl border border-[#e0d8c7] bg-[#fbf8f1] p-4 shadow-[0_1px_2px_rgba(61,48,28,0.06)]">
            <h2 className="text-sm font-semibold">Handwriting style</h2>

            <div className="mt-3">
              <label
                htmlFor="font-picker"
                className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8a7f6c]"
              >
                Font
              </label>
              <div className="mt-1.5 flex gap-2">
                <select
                  id="font-picker"
                  value={activeKey}
                  onChange={(event) => setFontKey(event.target.value)}
                  className="h-10 min-w-0 flex-1 rounded-lg border border-[#ddd4c2] bg-[#fffdf7] px-2.5 text-sm text-[#2b2620] outline-none focus:border-[#3a4a6b] focus:ring-2 focus:ring-[#3a4a6b]/15"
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
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-[#ddd4c2] bg-[#fffdf7] text-[#3a4a6b] transition-colors hover:bg-[#f2ecdf]"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              <p className="mt-1.5 text-[11px] text-[#8a7f6c]">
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
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#ddd4c2] bg-[#fffdf7] px-2.5 text-[11px] font-medium text-[#5c5345] transition-colors hover:bg-[#f2ecdf]"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit font
                  </button>
                  <a
                    href={activeCustomFont.downloadUrl}
                    download
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#ddd4c2] bg-[#fffdf7] px-2.5 text-[11px] font-medium text-[#5c5345] transition-colors hover:bg-[#f2ecdf]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download .ttf
                  </a>
                </div>
              ) : null}
            </div>

            {fonts.length > 0 ? (
              <div className="mt-3 rounded-lg border border-[#ece4d5] bg-[#f8f4ea] p-2">
                <p className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#a0947d]">
                  Your fonts
                </p>
                <ul className="max-h-32 space-y-1 overflow-y-auto">
                  {fonts.map((font) => (
                    <li
                      key={font.id}
                      className="flex items-center gap-0.5 rounded-md bg-white/70 px-2 py-1.5"
                    >
                      <span className="min-w-0 flex-1 truncate text-xs font-medium text-[#4b4336]">
                        {font.name}
                      </span>
                      <span className="shrink-0 pr-1 text-[10px] text-[#a99c84]">
                        {font.glyphCount} glyphs
                      </span>
                      <button
                        type="button"
                        onClick={() => setBuilder({ kind: "edit", fontId: font.id })}
                        aria-label={`Edit ${font.name}`}
                        title="Edit glyphs"
                        className="grid h-7 w-7 shrink-0 place-items-center rounded text-[#8a7f6c] transition-colors hover:bg-[#efe7d8] hover:text-[#3a4a6b]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <a
                        href={font.downloadUrl}
                        download
                        aria-label={`Download ${font.name} as TTF`}
                        title="Download .ttf"
                        className="grid h-7 w-7 shrink-0 place-items-center rounded text-[#8a7f6c] transition-colors hover:bg-[#efe7d8] hover:text-[#3a4a6b]"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleDeleteFont(font)}
                        aria-label={`Delete ${font.name}`}
                        title="Delete font"
                        className="grid h-7 w-7 shrink-0 place-items-center rounded text-[#a3977f] transition-colors hover:bg-[#f5e6e0] hover:text-[#a4503c]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <div className="flex items-baseline justify-between gap-1">
                  <label
                    htmlFor="font-size"
                    className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8a7f6c]"
                  >
                    Size
                  </label>
                  <span className="text-[11px] tabular-nums text-[#8a7f6c]">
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
                  className="ink-range mt-2 w-full"
                />
              </div>

              <div>
                <div className="flex items-baseline justify-between gap-1">
                  <label
                    htmlFor="line-height"
                    className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8a7f6c]"
                  >
                    Line gap
                  </label>
                  <span className="text-[11px] tabular-nums text-[#8a7f6c]">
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
                  className="ink-range mt-2 w-full"
                />
              </div>
            </div>

            <div className="mt-4">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8a7f6c]">
                  Ink
                </span>
                <span className="font-mono text-[10px] uppercase text-[#8a7f6c]">
                  {inkColor}
                </span>
              </div>
              <div className="mt-1.5 flex items-center gap-1.5">
                {INK_COLORS.map((color) => {
                  const isActive = inkColor.toLowerCase() === color.value.toLowerCase();

                  return (
                    <button
                      key={color.value}
                      type="button"
                      onClick={() => setInkColor(color.value)}
                      aria-label={`${color.label} ink`}
                      aria-pressed={isActive}
                      title={color.label}
                      style={{ backgroundColor: color.value }}
                      className={`h-7 w-7 rounded-full border transition-transform ${
                        isActive
                          ? "border-white ring-2 ring-[#3a4a6b] ring-offset-2 ring-offset-[#fbf8f1]"
                          : "border-black/10 hover:scale-105"
                      }`}
                    />
                  );
                })}
                <label
                  title="Custom ink colour"
                  className="relative grid h-7 w-7 place-items-center overflow-hidden rounded-full border border-dashed border-[#bfb3a0] bg-[#fffdf7] text-[#8a7f6c]"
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

            <div className="mt-4">
              <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8a7f6c]">
                Paper
              </span>
              <div
                role="group"
                aria-label="Paper style"
                className="mt-1.5 grid grid-cols-3 gap-1 rounded-lg border border-[#e2dacb] bg-[#f2ecdf] p-1"
              >
                {PAPER_STYLES.map((style) => {
                  const isActive = paperStyle === style.value;

                  return (
                    <button
                      key={style.value}
                      type="button"
                      onClick={() => setPaperStyle(style.value)}
                      aria-pressed={isActive}
                      className={`h-8 rounded-md text-xs font-medium transition-colors ${
                        isActive
                          ? "bg-[#fffdf7] text-[#2b2620] shadow-sm"
                          : "text-[#8a7f6c] hover:text-[#5c5345]"
                      }`}
                    >
                      {style.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Save --------------------------------------------------------- */}
          <form
            onSubmit={(event) => void handleSave(event)}
            className="rounded-2xl border border-[#e0d8c7] bg-[#fbf8f1] p-4 shadow-[0_1px_2px_rgba(61,48,28,0.06)]"
          >
            <label
              htmlFor="page-title"
              className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8a7f6c]"
            >
              Page title
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="page-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={120}
                placeholder="Untitled note"
                className="h-10 min-w-0 flex-1 rounded-lg border border-[#ddd4c2] bg-[#fffdf7] px-3 text-sm text-[#2b2620] outline-none placeholder:text-[#b3a88f] focus:border-[#3a4a6b] focus:ring-2 focus:ring-[#3a4a6b]/15"
              />
              <button
                type="submit"
                disabled={saving || !hasContent}
                title={!hasContent ? "Type something first" : undefined}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#2f3a54] px-4 text-sm font-semibold text-[#fdf8ec] transition-colors hover:bg-[#263049] disabled:opacity-45"
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                {activeDocumentId ? "Update" : "Save"}
              </button>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <p className="text-[11px] text-[#8a7f6c]">
                {!hasContent
                  ? "Type something to save."
                  : activeDocumentId
                    ? "Saving updates this page."
                    : "Text, font and style are saved together."}
              </p>
              <button
                type="button"
                onClick={handleNewPage}
                className="text-[11px] font-medium text-[#7c6f58] underline decoration-[#cfc4b0] underline-offset-2 hover:text-[#2b2620]"
              >
                New page
              </button>
            </div>
          </form>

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

        {/* Paper ---------------------------------------------------------- */}
        <section className="flex h-[68vh] min-h-[430px] min-w-0 flex-col overflow-hidden rounded-2xl border border-[#ddd4c2] bg-[#e9e3d6] lg:h-[calc(100vh-104px)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ddd4c2] bg-[#f7f3ea] px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#6d8a5b]" />
              <span className="text-sm font-medium">Live preview</span>
              <span className="truncate text-[11px] text-[#8a7f6c]">
                {activeFont?.label ?? "Caveat"} ·{" "}
                {PAPER_STYLES.find((style) => style.value === paperStyle)?.label}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleExportPdf()}
                disabled={pdfExporting || !hasContent}
                title={
                  !hasContent
                    ? "Type something first"
                    : "Download the rendered page as an A4 PDF"
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#d3c9b6] bg-[#fffdf7] px-3 text-xs font-medium text-[#4b4336] transition-colors hover:bg-[#f2ecdf] disabled:opacity-45"
              >
                {pdfExporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileText className="h-3.5 w-3.5" />
                )}
                {pdfExporting ? "Rendering…" : "Download PDF"}
              </button>

              <button
                type="button"
                onClick={() => void handleExport()}
                disabled={exporting || !hasContent}
                title={!hasContent ? "Type something first" : "Download this page as a PNG"}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#d3c9b6] bg-[#fffdf7] px-3 text-xs font-medium text-[#4b4336] transition-colors hover:bg-[#f2ecdf] disabled:opacity-45"
              >
                {exporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                {exporting ? "Rendering…" : "Download PNG"}
              </button>
            </div>
          </div>

          <div className="desk-texture min-h-0 flex-1 overflow-auto p-3 sm:p-5">
            <div className="mx-auto w-full max-w-[760px]">
              <PaperPreview
                html={previewHtml}
                paperRef={paperRef}
                fontFamily={activeFont?.family ?? "Caveat"}
                fontSize={fontSize}
                lineHeight={lineHeight}
                inkColor={inkColor}
                paperStyle={paperStyle}
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-[#ddd4c2] bg-[#f7f3ea] px-4 py-2 text-[11px] text-[#8a7f6c]">
            <span>Long text scrolls — PNG captures the whole sheet, PDF splits it into A4 pages.</span>
            <span className="hidden sm:inline">
              {plainText.length.toLocaleString()} chars
            </span>
          </div>
        </section>
      </main>

      <footer className="mx-auto max-w-[1560px] px-4 pb-6 pt-1 text-center text-[11px] text-[#a99c84] sm:px-6">
        Signed in as {user.name} · pages and fonts are stored in your account
        in the Neon Postgres database
      </footer>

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
            className={`pointer-events-auto max-w-md rounded-xl px-4 py-2.5 text-sm shadow-lg ${
              notice.type === "error"
                ? "bg-[#7d3427] text-[#fdf2ed]"
                : notice.type === "info"
                  ? "bg-[#3c4a63] text-[#f2f5fa]"
                  : "bg-[#2f3a2c] text-[#f1f7ec]"
            }`}
          >
            {notice.message}
          </div>
        </div>
      ) : null}
    </div>
  );
}
