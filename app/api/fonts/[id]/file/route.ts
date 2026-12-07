import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { jsonError, slugify } from "@/lib/http";

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/fonts/:id/file — serves the generated binary for the signed-in
 * owner only. `?download=1` makes the browser save it as a .ttf instead of
 * loading it.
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
    select: { name: true, ttf: true },
  });

  if (!font) {
    return jsonError("That font could not be found.", 404);
  }

  const download = new URL(request.url).searchParams.has("download");
  const disposition = download
    ? `attachment; filename="${slugify(font.name, "handwriting")}.ttf"`
    : `inline; filename="${slugify(font.name, "handwriting")}.ttf"`;

  return new Response(new Uint8Array(font.ttf), {
    status: 200,
    headers: {
      "Content-Type": "font/ttf",
      "Content-Disposition": disposition,
      "Content-Length": String(font.ttf.byteLength),
      // Edited fonts must never come from a stale HTTP cache.
      "Cache-Control": "no-store",
    },
  });
}
