"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { AlertTriangle, MailCheck } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-errors";
import { Field } from "@/components/ui/Field";

export function ForgotPasswordForm() {
  const [pending, startTransition] = useTransition();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const address = email.trim();
    if (!address) {
      setError("ایمیل حساب را وارد کنید");
      return;
    }

    startTransition(async () => {
      const result = await authClient.requestPasswordReset({
        email: address,
        redirectTo: "/reset-password",
      });

      if (result.error) {
        setError(authErrorMessage(result.error.message));
        return;
      }

      // Always the same answer, whether or not the address exists.
      setSentTo(address);
    });
  }

  if (sentTo) {
    return (
      <div className="auth-card">
        <h1>ایمیل بازیابی فرستاده شد</h1>
        <p>
          اگر حسابی با این ایمیل داشته باشی، لینک تعیین رمز جدید تا چند دقیقه
          دیگر می‌رسد.
        </p>

        <div className="alert ok" role="status">
          <MailCheck />
          <span dir="ltr" style={{ textAlign: "end" }}>
            {sentTo}
          </span>
        </div>

        <p className="hint-note">
          لینک تا یک ساعت معتبر است و فقط یک‌بار کار می‌کند. اگر ایمیل را ندیدی،
          پوشهٔ هرزنامه (Spam) را هم ببین.
        </p>

        <button
          type="button"
          className="btn"
          onClick={() => setSentTo(null)}
        >
          ارسال به آدرس دیگر
        </button>

        <p className="alt">
          <Link href="/login">بازگشت به ورود</Link>
        </p>
      </div>
    );
  }

  return (
    <div className="auth-card">
      <h1>فراموشی رمز عبور</h1>
      <p>
        ایمیل حسابت را وارد کن؛ لینک تعیین رمز جدید به همان آدرس فرستاده می‌شود.
      </p>

      <form onSubmit={submit} noValidate>
        <Field label="ایمیل" htmlFor="forgot-email">
          <input
            id="forgot-email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            dir="ltr"
            style={{ textAlign: "end" }}
          />
        </Field>

        {error ? (
          <div className="alert" role="alert">
            <AlertTriangle />
            <span>{error}</span>
          </div>
        ) : null}

        <button type="submit" className="btn" disabled={pending}>
          {pending ? <span className="spinner" /> : null}
          ارسال لینک بازیابی
        </button>
      </form>

      <p className="alt">
        رمزت را یادت آمد؟ <Link href="/login">ورود</Link>
      </p>
    </div>
  );
}
