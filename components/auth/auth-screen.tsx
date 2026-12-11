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
    <div className="flex min-h-dvh flex-col bg-[var(--bg)] text-[var(--text)]">
      <header className="app-header">
        <div className="app-header-inner">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="brand-mark" aria-hidden>
              <PenLine className="h-[17px] w-[17px]" />
            </span>
            <div className="min-w-0">
              <p className="brand-name truncate">Handwritten</p>
              <p className="brand-tagline hidden truncate sm:block">
                Type it. Watch it become handwriting.
              </p>
            </div>
          </div>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-[1180px] flex-1 items-stretch gap-8 px-4 py-8 sm:px-6 lg:grid-cols-[1.05fr_minmax(0,420px)] lg:gap-14 lg:py-12">
        {/* Sample sheet: shows what the tool makes before you sign up. */}
        <section className="relative order-2 hidden lg:order-1 lg:flex lg:flex-col lg:justify-center">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[var(--muted)]">
            A page made here
          </p>

          <div className="mt-4 rounded-[18px] bg-[var(--surface-muted)] p-6 xl:p-10">
            <div
              aria-hidden
              className="relative rounded-[3px] bg-white px-8 py-9 shadow-[var(--shadow-sheet)] xl:px-12 xl:py-12"
              style={{
                backgroundImage:
                  "repeating-linear-gradient(to bottom, transparent 0, transparent 33px, rgba(44,58,82,0.16) 33px, rgba(44,58,82,0.16) 34px)",
              }}
            >
              <p
                className="text-[15px] text-[#8d8d86]"
                style={{ fontFamily: "'Caveat', cursive" }}
              >
                12 March
              </p>
              <p
                className="mt-2 text-[34px] leading-[34px] text-[#1b1a17]"
                style={{ fontFamily: "'Caveat', cursive" }}
              >
                Dear Sam,
              </p>
              <p
                className="mt-1 text-[27px] leading-[34px] text-[#22304a]"
                style={{ fontFamily: "'Caveat', cursive" }}
              >
                Thank you for the long walk by the river. I kept the small stone
                you found and put it on my desk, next to the lamp.
              </p>
              <p
                className="mt-1 text-[27px] leading-[34px] text-[#22304a]"
                style={{ fontFamily: "'Caveat', cursive" }}
              >
                Write back soon, Ada
              </p>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-3 gap-4">
            {[
              { title: "Your own font", note: "Draw 73 glyphs once." },
              { title: "Live paper", note: "See every keystroke." },
              { title: "PNG and PDF", note: "Print a real page." },
            ].map((item) => (
              <div key={item.title}>
                <p className="text-[12.5px] font-semibold">{item.title}</p>
                <p className="mt-0.5 text-[11.5px] leading-4 text-[var(--muted)]">
                  {item.note}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="order-1 flex w-full flex-col justify-center lg:order-2">
          <div className="rounded-[18px] border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-7">
            <div className="ui-seg" role="group" aria-label="Account action">
              <button
                type="button"
                onClick={() => switchMode("signup")}
                aria-pressed={mode === "signup"}
                className="ui-seg-btn"
              >
                Create account
              </button>
              <button
                type="button"
                onClick={() => switchMode("login")}
                aria-pressed={mode === "login"}
                className="ui-seg-btn"
              >
                Sign in
              </button>
            </div>

            <h1 className="mt-6 font-[family-name:var(--serif)] text-[26px] leading-tight tracking-tight">
              {mode === "signup" ? "Start your notebook" : "Welcome back"}
            </h1>
            <p className="mt-1.5 text-[12.5px] leading-5 text-[var(--muted)]">
              {mode === "signup"
                ? "Your pages and hand-drawn fonts are saved to this account."
                : "Sign in to open your saved pages and fonts."}
            </p>

            <form
              onSubmit={(event) => void handleSubmit(event)}
              className="mt-6 space-y-3.5"
            >
              {mode === "signup" ? (
                <label className="block">
                  <span className="ui-label">Your name</span>
                  <input
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    autoComplete="name"
                    required
                    minLength={2}
                    maxLength={60}
                    placeholder="Ada Lovelace"
                    className="ui-field mt-1.5"
                  />
                </label>
              ) : null}

              <label className="block">
                <span className="ui-label">Email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoComplete="email"
                  required
                  placeholder="you@example.com"
                  className="ui-field mt-1.5"
                />
              </label>

              <label className="block">
                <span className="ui-label">Password</span>
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                  required
                  minLength={8}
                  maxLength={200}
                  placeholder={
                    mode === "signup" ? "At least 8 characters" : "Your password"
                  }
                  className="ui-field mt-1.5"
                />
              </label>

              {error ? (
                <p
                  role="alert"
                  className="rounded-[var(--radius)] border border-[var(--danger)] bg-[var(--danger-soft)] px-3 py-2 text-[12px] leading-5 text-[var(--danger)]"
                >
                  {error}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={submitting}
                className="ui-btn ui-btn-primary h-11 w-full text-[13.5px]"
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

            <p className="mt-4 flex items-start gap-1.5 text-[11px] leading-4 text-[var(--muted)]">
              <LockKeyhole className="mt-0.5 h-3 w-3 shrink-0" />
              Passwords are stored as salted scrypt hashes. Your session stays in
              an HttpOnly cookie on this browser.
            </p>
          </div>

          <p className="mt-4 text-center text-[11.5px] text-[var(--muted)]">
            {mode === "signup"
              ? "Already have an account?"
              : "New to Handwritten?"}{" "}
            <button
              type="button"
              onClick={() => switchMode(mode === "signup" ? "login" : "signup")}
              className="font-semibold text-[var(--text)] underline decoration-[var(--border-strong)] underline-offset-2"
            >
              {mode === "signup" ? "Sign in" : "Create an account"}
            </button>
          </p>
        </section>
      </main>
    </div>
  );
}
