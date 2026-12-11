"use client";

import { FileText, Loader2, Trash2 } from "lucide-react";

import type { DocumentSummary } from "@/lib/types";

interface DocumentsPanelProps {
  documents: DocumentSummary[];
  activeId: string | null;
  loading: boolean;
  openingId: string | null;
  fontIds: string[];
  onOpen: (id: string) => void;
  onDelete: (document: DocumentSummary) => void;
}

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});

function formatDate(iso: string): string {
  const date = new Date(iso);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return dateFormatter.format(date);
}

function fontLabel(document: DocumentSummary, fontIds: string[]): string {
  if (!document.fontId) {
    return "Caveat";
  }

  const exists = fontIds.includes(document.fontId);
  return exists ? (document.fontName ?? "Custom font") : `${document.fontName ?? "Custom font"} (deleted)`;
}

/**
 * The saved-pages list. Each row reopens a page from the database; delete is a
 * separate button so opening is always one click.
 */
export function DocumentsPanel({
  documents,
  activeId,
  loading,
  openingId,
  fontIds,
  onOpen,
  onDelete,
}: DocumentsPanelProps) {
  return (
    <section aria-label="Saved pages">
      <div className="panel-section-head">
        <h3 className="panel-section-title">
          <span className="inline-flex items-center gap-1.5">
            <FileText className="h-3.5 w-3.5 text-[var(--muted)]" />
            Saved pages
          </span>
        </h3>
        <span className="ui-chip">{documents.length}</span>
      </div>

      {loading ? (
        <div className="space-y-1.5">
          {[0, 1, 2].map((row) => (
            <div
              key={row}
              className="h-11 animate-pulse rounded-[var(--radius)] bg-[var(--surface-muted)]"
            />
          ))}
        </div>
      ) : documents.length === 0 ? (
        <div className="rounded-[var(--radius)] border border-dashed border-[var(--border)] px-4 py-6 text-center">
          <p className="text-[13px] font-medium">No saved pages yet</p>
          <p className="mt-1 text-[11.5px] leading-5 text-[var(--muted)]">
            Type something and press Save. Your text, font and style are stored
            together, ready to reopen.
          </p>
        </div>
      ) : (
        <ul className="max-h-72 space-y-1 overflow-y-auto">
          {documents.map((document) => {
            const isActive = document.id === activeId;
            const isOpening = document.id === openingId;

            return (
              <li key={document.id} className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onOpen(document.id)}
                  aria-current={isActive ? "true" : undefined}
                  className={`min-w-0 flex-1 rounded-[var(--radius)] border px-2.5 py-2 text-left transition-colors ${
                    isActive
                      ? "border-[var(--border-strong)] bg-[var(--surface-subtle)]"
                      : "border-transparent hover:bg-[var(--surface-subtle)]"
                  } ${isOpening ? "opacity-60" : ""}`}
                >
                  <span className="flex items-center gap-1.5">
                    <span className="block min-w-0 flex-1 truncate text-[12.5px] font-medium">
                      {document.title}
                    </span>
                    {isOpening ? (
                      <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[var(--muted)]" />
                    ) : null}
                  </span>
                  <span className="mt-0.5 block truncate text-[10.5px] text-[var(--muted)]">
                    {fontLabel(document, fontIds)} · {formatDate(document.updatedAt)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(document)}
                  aria-label={`Delete ${document.title}`}
                  title="Delete page"
                  className="icon-btn icon-btn-danger h-8 w-8 shrink-0 rounded-md"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
