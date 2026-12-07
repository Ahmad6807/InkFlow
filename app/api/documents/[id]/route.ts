import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { parseDocumentPayload } from "@/lib/document-payload";
import { contentSnippet } from "@/lib/rich-text";
import { json, jsonError, readJsonBody } from "@/lib/http";
import type { PaperStyle } from "@/lib/types";

type RouteContext = { params: Promise<{ id: string }> };

/** GET /api/documents/:id — full content for reopening one of the user's pages. */
export async function GET(
  _request: Request,
  context: RouteContext,
): Promise<Response> {
  const auth = await requireUser();

  if (!auth.user) {
    return auth.response;
  }

  const { id } = await context.params;

  const document = await prisma.document.findFirst({
    where: { id, userId: auth.user.id },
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

  if (!document) {
    return jsonError("That saved page could not be found.", 404);
  }

  return json({
    document: {
      id: document.id,
      title: document.title,
      content: document.content,
      snippet: contentSnippet(document.content),
      fontId: document.fontId,
      fontName: document.fontName,
      fontSize: document.fontSize,
      lineHeight: document.lineHeight,
      inkColor: document.inkColor,
      paperStyle: document.paperStyle as PaperStyle,
      createdAt: document.createdAt.toISOString(),
      updatedAt: document.updatedAt.toISOString(),
    },
  });
}

/** PUT /api/documents/:id — overwrite one of the user's saved pages. */
export async function PUT(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const auth = await requireUser();

  if (!auth.user) {
    return auth.response;
  }

  const userId = auth.user.id;
  const { id } = await context.params;

  const existing = await prisma.document.findFirst({
    where: { id, userId },
    select: { id: true },
  });

  if (!existing) {
    return jsonError("That saved page could not be found.", 404);
  }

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

  const document = await prisma.document.update({
    where: { id },
    data: {
      title: payload.title,
      content: payload.content,
      fontId: payload.fontId,
      fontName,
      fontSize: payload.fontSize,
      lineHeight: payload.lineHeight,
      inkColor: payload.inkColor,
      paperStyle: payload.paperStyle,
    },
    select: { createdAt: true, updatedAt: true },
  });

  return json({
    document: {
      id,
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
  });
}

/** DELETE /api/documents/:id */
export async function DELETE(
  _request: Request,
  context: RouteContext,
): Promise<Response> {
  const auth = await requireUser();

  if (!auth.user) {
    return auth.response;
  }

  const { id } = await context.params;

  const existing = await prisma.document.findFirst({
    where: { id, userId: auth.user.id },
    select: { id: true },
  });

  if (!existing) {
    return jsonError("That saved page could not be found.", 404);
  }

  await prisma.document.delete({ where: { id } });

  return json({ ok: true });
}
