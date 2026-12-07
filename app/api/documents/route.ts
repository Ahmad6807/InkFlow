import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { parseDocumentPayload } from "@/lib/document-payload";
import { contentSnippet } from "@/lib/rich-text";
import { json, jsonError, readJsonBody } from "@/lib/http";
import type { PaperStyle } from "@/lib/types";

/**
 * GET  /api/documents — the signed-in user's saved-pages list.
 * POST /api/documents — save the current editor as a new page for that user.
 */

export async function GET(): Promise<Response> {
  const auth = await requireUser();

  if (!auth.user) {
    return auth.response;
  }

  const documents = await prisma.document.findMany({
    where: { userId: auth.user.id },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      title: true,
      content: true,
      fontId: true,
      fontName: true,
      fontSize: true,
      lineHeight: true,
      inkColor: true,
      paperStyle: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  return json({
    documents: documents.map((document) => ({
      id: document.id,
      title: document.title,
      snippet: contentSnippet(document.content),
      fontId: document.fontId,
      fontName: document.fontName,
      fontSize: document.fontSize,
      lineHeight: document.lineHeight,
      inkColor: document.inkColor,
      paperStyle: document.paperStyle as PaperStyle,
      createdAt: document.createdAt.toISOString(),
      updatedAt: document.updatedAt.toISOString(),
    })),
  });
}

export async function POST(request: Request): Promise<Response> {
  const auth = await requireUser();

  if (!auth.user) {
    return auth.response;
  }

  const userId = auth.user.id;
  const body = await readJsonBody(request);
  const parsed = parseDocumentPayload(body);

  if (!parsed.ok) {
    return jsonError(parsed.error);
  }

  const payload = parsed.value;

  let fontName = payload.fontName;

  if (payload.fontId) {
    const font = await prisma.font.findFirst({
      where: { id: payload.fontId, userId },
      select: { id: true, name: true },
    });

    if (!font) {
      return jsonError(
        "That font no longer exists. Pick another font and save again.",
      );
    }

    fontName = font.name;
  } else {
    fontName = null;
  }

  const document = await prisma.document.create({
    data: {
      userId,
      title: payload.title,
      content: payload.content,
      fontId: payload.fontId,
      fontName,
      fontSize: payload.fontSize,
      lineHeight: payload.lineHeight,
      inkColor: payload.inkColor,
      paperStyle: payload.paperStyle,
    },
    select: { id: true, createdAt: true, updatedAt: true },
  });

  return json(
    {
      document: {
        id: document.id,
        title: payload.title,
        snippet: contentSnippet(payload.content),
        fontId: payload.fontId,
        fontName,
        fontSize: payload.fontSize,
        lineHeight: payload.lineHeight,
        inkColor: payload.inkColor,
        paperStyle: payload.paperStyle,
        createdAt: document.createdAt.toISOString(),
        updatedAt: document.updatedAt.toISOString(),
      },
    },
    201,
  );
}
