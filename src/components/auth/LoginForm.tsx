"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-errors";
import { Field } from "@/components/ui/Field";
import { PasswordInput } from "@/components/ui/PasswordInput";

export function LoginForm() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError("ایمیل و رمز عبور را وارد کنید");
      return;
    }

    startTransition(async () => {
      const result = await authClient.signIn.email({
        email: email.trim(),
        password,
        rememberMe: true,
      });

      if (result.error) {
        setError(authErrorMessage(result.error.message));
        return;
      }

      router.replace("/dashboard");
      router.refresh();
    });
  }

  return (
    <div className="auth-card">
      <h1>خوش برگشتی</h1>
      <p>برای دیدن داشبورد مالی‌ات وارد حساب کاربری شو.</p>

      <form onSubmit={submit} noValidate>
        <Field label="ایمیل" htmlFor="login-email">
          <input
            id="login-email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            dir="ltr"
            style={{ textAlign: "end" }}
          />
        </Field>

        <Field label="رمز عبور" htmlFor="login-password">
          <PasswordInput
            id="login-password"
            label="رمز عبور"
            value={password}
            onChange={setPassword}
            placeholder="••••••••"
            autoComplete="current-password"
          />
        </Field>

        <div className="auth-forgot">
          <Link href="/forgot-password">رمز عبور را فراموش کرده‌ای؟</Link>
        </div>

        {error ? (
          <div className="alert" role="alert">
            <AlertTriangle />
            <span>{error}</span>
          </div>
        ) : null}

        <button type="submit" className="btn" disabled={pending}>
          {pending ? <span className="spinner" /> : null}
          ورود به حساب
        </button>
      </form>

      <p className="alt">
        حساب نداری؟ <Link href="/register">ثبت‌نام کن</Link>
      </p>
    </div>
  );
}
