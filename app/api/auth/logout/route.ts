import { NextResponse } from "next/server";

import {
  deleteSession,
  getSessionToken,
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/lib/auth";

/** POST /api/auth/logout — ends this browser's session. */
export async function POST(): Promise<Response> {
  const token = await getSessionToken();
  await deleteSession(token);

  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, "", sessionCookieOptions(0));
  return response;
}
