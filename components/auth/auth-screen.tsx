"use client";

import { ArrowRight, Loader2, LockKeyhole, PenLine } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { ThemeToggle } from "@/components/theme/theme-toggle";

type Mode = "signup" | "login";

/**
 * Shown by the server page whenever there is no valid session cookie. Creating
 * an account stores the user in the database and immediately signs this browser
 * in, so the studio opens with that account's pages and fonts.
 */
export function AuthScreen() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("signup");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const switchMode = (next: Mode): void => {
    setMode(next);
    setError(null);
  };

  const handleSubmit = async (
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          mode === "signup" ? { name, email, password } : { email, password },
        ),
      });
      const data = (await response.json().catch(() => null)) as
        | { error?: string }
        | null;

      if (!response.ok) {
        setError(data?.error ?? "Something went wrong. Please try again.");
        setSubmitting(false);
        return;
      }

      // The server page reads the new session cookie and swaps to the studio.
      router.refresh();
    } catch {
      setError("The server could not be reached. Check your connection and try again.");
      setSubmitting(false);
    }
  };

  return (
    <div className="desk-texture flex min-h-screen items-center justify-center bg-[#f2eee5] px-4 py-10 text-[#2b2620]">
      <ThemeToggle className="fixed right-4 top-4 z-20" />
      <div className="w-full max-w-[440px]">
        <div className="mb-5 flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#2f3a54] text-[#fdf8ec] shadow-sm">
            <PenLine className="h-5 w-5" />
          </span>
          <div>
            <p className="font-serif text-2xl font-semibold leading-none tracking-tight">
              Handwritten
            </p>
            <p className="mt-1 text-[11px] text-[#8a7f6c]">
              Type it. Watch it become handwriting.
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-[#e0d8c7] bg-[#fbf8f1] p-5 shadow-[0_18px_45px_-30px_rgba(61,48,28,0.55)] sm:p-7">
          <div className="flex rounded-lg border border-[#e2dacb] bg-[#f2ecdf] p-1">
            <button
              type="button"
              onClick={() => switchMode("signup")}
              aria-pressed={mode === "signup"}
              className={`h-9 flex-1 rounded-md text-xs font-semibold transition-colors ${
                mode === "signup"
                  ? "bg-[#fffdf7] text-[#2b2620] shadow-sm"
                  : "text-[#8a7f6c] hover:text-[#5c5345]"
              }`}
            >
              Create account
            </button>
            <button
              type="button"
              onClick={() => switchMode("login")}
              aria-pressed={mode === "login"}
              className={`h-9 flex-1 rounded-md text-xs font-semibold transition-colors ${
                mode === "login"
                  ? "bg-[#fffdf7] text-[#2b2620] shadow-sm"
                  : "text-[#8a7f6c] hover:text-[#5c5345]"
              }`}
            >
              Sign in
            </button>
          </div>

          <h1 className="mt-5 font-serif text-2xl leading-tight">
            {mode === "signup" ? "Start your notebook" : "Welcome back"}
          </h1>
          <p className="mt-1 text-xs leading-5 text-[#8a7f6c]">
            {mode === "signup"
              ? "Your pages and hand-drawn fonts are saved to this account."
              : "Sign in to open your saved pages and fonts."}
          </p>

          <form onSubmit={(event) => void handleSubmit(event)} className="mt-5 space-y-3">
            {mode === "signup" ? (
              <label className="block">
                <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8a7f6c]">
                  Your name
                </span>
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  autoComplete="name"
                  required
                  minLength={2}
                  maxLength={60}
                  placeholder="Ada Lovelace"
                  className="mt-1.5 h-11 w-full rounded-lg border border-[#ddd4c2] bg-[#fffdf7] px-3 text-sm outline-none placeholder:text-[#b3a88f] focus:border-[#3a4a6b] focus:ring-2 focus:ring-[#3a4a6b]/15"
                />
              </label>
            ) : null}

            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8a7f6c]">
                Email
              </span>
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="email"
                required
                placeholder="you@example.com"
                className="mt-1.5 h-11 w-full rounded-lg border border-[#ddd4c2] bg-[#fffdf7] px-3 text-sm outline-none placeholder:text-[#b3a88f] focus:border-[#3a4a6b] focus:ring-2 focus:ring-[#3a4a6b]/15"
              />
            </label>

            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8a7f6c]">
                Password
              </span>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                required
                minLength={8}
                maxLength={200}
                placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
                className="mt-1.5 h-11 w-full rounded-lg border border-[#ddd4c2] bg-[#fffdf7] px-3 text-sm outline-none placeholder:text-[#b3a88f] focus:border-[#3a4a6b] focus:ring-2 focus:ring-[#3a4a6b]/15"
              />
            </label>

            {error ? (
              <p
                role="alert"
                className="rounded-lg border border-[#e5c2b8] bg-[#f8ebe6] px-3 py-2 text-xs leading-5 text-[#8c3b28]"
              >
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#2f3a54] text-sm font-semibold text-[#fdf8ec] transition-colors hover:bg-[#263049] disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowRight className="h-4 w-4" />
              )}
              {submitting
                ? mode === "signup"
                  ? "Creating your account…"
                  : "Signing in…"
                : mode === "signup"
                  ? "Create account"
                  : "Sign in"}
            </button>
          </form>

          <p className="mt-4 flex items-center gap-1.5 text-[10px] leading-4 text-[#a99c84]">
            <LockKeyhole className="h-3 w-3 shrink-0" />
            Passwords are stored as salted scrypt hashes. Your session stays in
            an HttpOnly cookie on this browser.
          </p>
        </div>

        <p className="mt-4 text-center text-[11px] text-[#a99c84]">
          {mode === "signup"
            ? "Already have an account?"
            : "New to Handwritten?"}{" "}
          <button
            type="button"
            onClick={() => switchMode(mode === "signup" ? "login" : "signup")}
            className="font-medium text-[#7c6f58] underline decoration-[#cfc4b0] underline-offset-2 hover:text-[#2b2620]"
          >
            {mode === "signup" ? "Sign in" : "Create an account"}
          </button>
        </p>
      </div>
    </div>
  );
}
