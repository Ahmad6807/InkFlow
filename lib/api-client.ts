import type {
  DocumentDetail,
  DocumentSummary,
  FontDetail,
  PaperStyle,
  StoredFont,
} from "./types";

class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;

  try {
    const isFormData =
      typeof FormData !== "undefined" && init?.body instanceof FormData;

    response = await fetch(url, {
      ...init,
      headers: {
        ...(init?.body && !isFormData ? { "Content-Type": "application/json" } : {}),
        ...init?.headers,
      },
      cache: "no-store",
    });
  } catch {
    throw new ApiError(
      "Could not reach the server. Check that the app is still running.",
      0,
    );
  }

  const data = (await response.json().catch(() => null)) as
    | { error?: string }
    | null;

  if (!response.ok) {
    throw new ApiError(
      data?.error ?? `Something went wrong (HTTP ${response.status}).`,
      response.status,
    );
  }

  return data as T;
}

export interface DocumentInput {
  title: string;
  content: string;
  fontId: string | null;
  fontName: string | null;
  fontSize: number;
  lineHeight: number;
  inkColor: string;
  paperStyle: PaperStyle;
}

export const api = {
  async listFonts(): Promise<{ fonts: StoredFont[] }> {
    return request<{ fonts: StoredFont[] }>("/api/fonts");
  },

  async createFont(
    name: string,
    strokes: unknown,
    spacing?: { letterGap: number; wordGap: number },
  ): Promise<{ font: StoredFont }> {
    return request<{ font: StoredFont }>("/api/fonts", {
      method: "POST",
      body: JSON.stringify({ name, strokes, ...spacing }),
    });
  },

  async uploadFont(
    name: string,
    file: File,
  ): Promise<{ font: StoredFont }> {
    const body = new FormData();
    body.append("name", name);
    body.append("file", file);

    return request<{ font: StoredFont }>("/api/fonts/upload", {
      method: "POST",
      body,
    });
  },

  async getFont(id: string): Promise<{ font: FontDetail }> {
    return request<{ font: FontDetail }>(`/api/fonts/${id}`);
  },

  async updateFont(
    id: string,
    input: {
      name?: string;
      strokes?: unknown;
      letterGap?: number;
      wordGap?: number;
    },
  ): Promise<{ font: StoredFont }> {
    return request<{ font: StoredFont }>(`/api/fonts/${id}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  },

  async deleteFont(id: string): Promise<{ ok: true }> {
    return request<{ ok: true }>(`/api/fonts/${id}`, { method: "DELETE" });
  },

  async listDocuments(): Promise<{ documents: DocumentSummary[] }> {
    return request<{ documents: DocumentSummary[] }>("/api/documents");
  },

  async getDocument(id: string): Promise<{ document: DocumentDetail }> {
    return request<{ document: DocumentDetail }>(`/api/documents/${id}`);
  },

  async createDocument(
    input: DocumentInput,
  ): Promise<{ document: DocumentSummary }> {
    return request<{ document: DocumentSummary }>("/api/documents", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  async updateDocument(
    id: string,
    input: DocumentInput,
  ): Promise<{ document: DocumentSummary }> {
    return request<{ document: DocumentSummary }>(`/api/documents/${id}`, {
      method: "PUT",
      body: JSON.stringify(input),
    });
  },

  async deleteDocument(id: string): Promise<{ ok: true }> {
    return request<{ ok: true }>(`/api/documents/${id}`, { method: "DELETE" });
  },
};

export function messageOf(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }

  return "Something went wrong. Please try again.";
}
