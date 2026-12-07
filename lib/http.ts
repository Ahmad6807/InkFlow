/**
 * Tiny helpers for route handlers. Kept together so every API response has the
 * same error shape: `{ error: "readable message" }`.
 */

export function jsonError(message: string, status = 400): Response {
  return Response.json({ error: message }, { status });
}

export function json<T>(data: T, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export function slugify(value: string, fallback = "font"): string {
  const slug = value
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .toLowerCase();

  return slug.length > 0 ? slug : fallback;
}
