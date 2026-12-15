import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { jsonError, slugify } from "@/lib/http";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/fonts/:id/file — serves the font binary for the signed-in owner
 * only. `?download=1` makes the browser save it instead of loading it. Drawn
 * fonts are .ttf, uploaded fonts keep their own format (.ttf or .otf).
 */
export async function GET(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const auth = await requireUser();

  if (!auth.user) {
    return auth.response;
  }

  const { id } = await context.params;

  const font = await prisma.font.findFirst({
    where: { id, userId: auth.user.id },
    select: { name: true, ttf: true, format: true },
  });

  if (!font) {
    return jsonError("That font could not be found.", 404);
  }

  const isOtf = font.format === "otf";
  const extension = isOtf ? "otf" : "ttf";
  const download = new URL(request.url).searchParams.has("download");
  const disposition = download
    ? `attachment; filename="${slugify(font.name, "handwriting")}.${extension}"`
    : `inline; filename="${slugify(font.name, "handwriting")}.${extension}"`;

  return new Response(new Uint8Array(font.ttf), {
    status: 200,
    headers: {
      "Content-Type": isOtf ? "font/otf" : "font/ttf",
      "Content-Disposition": disposition,
      "Content-Length": String(font.ttf.byteLength),
      // Edited fonts must never come from a stale HTTP cache.
      "Cache-Control": "no-store",
    },
  });
}
