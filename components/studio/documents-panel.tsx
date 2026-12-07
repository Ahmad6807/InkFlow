"use client";

import { FileText, Trash2 } from "lucide-react";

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
    <section className="rounded-2xl border border-[#e0d8c7] bg-[#fbf8f1] shadow-[0_1px_2px_rgba(61,48,28,0.06)]">
      <div className="flex items-center justify-between gap-2 border-b border-[#eee7d9] px-4 py-3">
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-[#8a7f6c]" />
          <h2 className="text-sm font-semibold">Saved pages</h2>
        </div>
        <span className="rounded-full bg-[#efe8d9] px-2 py-0.5 text-[10px] font-medium text-[#7c6f58]">
          {documents.length}
        </span>
      </div>

      <div className="p-2.5">
        {loading ? (
          <div className="space-y-2 p-1">
            {[0, 1, 2].map((row) => (
              <div
                key={row}
                className="h-11 animate-pulse rounded-lg bg-[#efe9dc]"
              />
            ))}
          </div>
        ) : documents.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#ddd3c0] bg-[#f8f4ea]/60 px-4 py-6 text-center">
            <p className="text-sm font-medium text-[#5c5345]">No saved pages yet</p>
            <p className="mt-1 text-xs leading-5 text-[#9a8d76]">
              Type something and press Save. Your text, font and style are stored
              together, ready to reopen.
            </p>
          </div>
        ) : (
          <ul className="max-h-72 space-y-1 overflow-y-auto pr-0.5">
            {documents.map((document) => {
              const isActive = document.id === activeId;
              const isOpening = document.id === openingId;

              return (
                <li key={document.id} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onOpen(document.id)}
                    aria-current={isActive ? "true" : undefined}
                    className={`min-w-0 flex-1 rounded-lg px-2.5 py-2 text-left transition-colors ${
                      isActive
                        ? "bg-[#e9e3f0]/70 ring-1 ring-inset ring-[#c9bfa9]"
                        : "hover:bg-[#f1ebdd]"
                    } ${isOpening ? "opacity-60" : ""}`}
                  >
                    <span className="block truncate text-[13px] font-medium text-[#38322a]">
                      {document.title}
                    </span>
                    <span className="mt-0.5 block truncate text-[10.5px] text-[#9a8d76]">
                      {fontLabel(document, fontIds)} · {formatDate(document.updatedAt)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(document)}
                    aria-label={`Delete ${document.title}`}
                    title="Delete page"
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#a3977f] transition-colors hover:bg-[#f5e6e0] hover:text-[#a4503c]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
