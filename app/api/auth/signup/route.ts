import { NextResponse } from "next/server";

import {
  cleanName,
  createSession,
  hashPassword,
  normalizeEmail,
  SESSION_COOKIE,
  sessionCookieOptions,
  validPassword,
} from "@/lib/auth";
import { prisma } from "@/lib/db";
import { readJsonBody } from "@/lib/http";

/**
 * POST /api/auth/signup — creates an account, signs the browser in and stores
 * the session as an HttpOnly cookie.
 */
export async function POST(request: Request): Promise<Response> {
  const body = await readJsonBody(request);

  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Enter your account details." }, { status: 400 });
  }

  const payload = body as { name?: unknown; email?: unknown; password?: unknown };
  const name = cleanName(payload.name);
  const email = normalizeEmail(payload.email);
  const password = validPassword(payload.password);

  if (!name) {
    return NextResponse.json(
      { error: "Enter your name (2–60 characters)." },
      { status: 400 },
    );
  }

  if (!email) {
    return NextResponse.json(
      { error: "Enter a valid email address." },
      { status: 400 },
    );
  }

  if (!password) {
    return NextResponse.json(
      { error: "Use a password of at least 8 characters." },
      { status: 400 },
    );
  }

  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });

  if (existing) {
    return NextResponse.json(
      {
        error:
          "An account with that email already exists. Sign in instead.",
      },
      { status: 409 },
    );
  }

  try {
    const passwordHash = await hashPassword(password);
    const user = await prisma.user.create({
      data: { name, email, passwordHash },
      select: { id: true, name: true, email: true },
    });
    const { token, maxAge } = await createSession(user.id);

    const response = NextResponse.json(
      { user: { name: user.name, email: user.email } },
      { status: 201 },
    );
    response.cookies.set(
      SESSION_COOKIE,
      token,
      sessionCookieOptions(maxAge),
    );
    return response;
  } catch (error) {
    console.error("Sign-up failed:", error);
    return NextResponse.json(
      { error: "The account could not be created. Try again." },
      { status: 500 },
    );
  }
}
