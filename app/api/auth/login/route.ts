import { NextResponse } from "next/server";

import {
  createSession,
  normalizeEmail,
  SESSION_COOKIE,
  sessionCookieOptions,
  verifyPassword,
} from "@/lib/auth";
import { prisma } from "@/lib/db";
import { readJsonBody } from "@/lib/http";

/**
 * POST /api/auth/login — checks the password and starts a cookie session.
 */
export async function POST(request: Request): Promise<Response> {
  const body = await readJsonBody(request);

  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      { error: "Enter your email and password." },
      { status: 400 },
    );
  }

  const payload = body as { email?: unknown; password?: unknown };
  const email = normalizeEmail(payload.email);
  const password = typeof payload.password === "string" ? payload.password : "";

  if (!email || !password) {
    return NextResponse.json(
      { error: "Enter your email and password." },
      { status: 400 },
    );
  }

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, name: true, email: true, passwordHash: true },
  });

  const passwordMatches = user
    ? await verifyPassword(password, user.passwordHash)
    : false;

  if (!user || !passwordMatches) {
    return NextResponse.json(
      { error: "That email and password do not match an account." },
      { status: 401 },
    );
  }

  try {
    const { token, maxAge } = await createSession(user.id);
    const response = NextResponse.json({
      user: { name: user.name, email: user.email },
    });
    response.cookies.set(
      SESSION_COOKIE,
      token,
      sessionCookieOptions(maxAge),
    );
    return response;
  } catch (error) {
    console.error("Sign-in failed:", error);
    return NextResponse.json(
      { error: "You could not be signed in. Try again." },
      { status: 500 },
    );
  }
}
