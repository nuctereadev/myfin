"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-errors";
import { Field } from "@/components/ui/Field";

export function RegisterForm() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError("نام را وارد کنید");
      return;
    }
    if (!email.trim()) {
      setError("ایمیل را وارد کنید");
      return;
    }
    if (password.length < 8) {
      setError("رمز عبور باید حداقل ۸ کاراکتر باشد");
      return;
    }
    if (password !== confirm) {
      setError("رمز عبور و تکرار آن یکسان نیست");
      return;
    }

    startTransition(async () => {
      const result = await authClient.signUp.email({
        name: name.trim(),
        email: email.trim(),
        password,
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
      <h1>ساخت حساب جدید</h1>
      <p>حساب تو با موجودی صفر و بدون هیچ داده‌ای شروع می‌شود.</p>

      <form onSubmit={submit} noValidate>
        <Field label="نام" htmlFor="reg-name">
          <input
            id="reg-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="نام و نام خانوادگی"
            autoComplete="name"
          />
        </Field>

        <Field label="ایمیل" htmlFor="reg-email">
          <input
            id="reg-email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            dir="ltr"
            style={{ textAlign: "end" }}
          />
        </Field>

        <Field label="رمز عبور" htmlFor="reg-password" hint="حداقل ۸ کاراکتر">
          <input
            id="reg-password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="••••••••"
            autoComplete="new-password"
            dir="ltr"
            style={{ textAlign: "end" }}
          />
        </Field>

        <Field label="تکرار رمز عبور" htmlFor="reg-confirm">
          <input
            id="reg-confirm"
            type="password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            placeholder="••••••••"
            autoComplete="new-password"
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
          ساخت حساب
        </button>
      </form>

      <p className="alt">
        قبلاً ثبت‌نام کرده‌ای؟ <Link href="/login">ورود</Link>
      </p>
    </div>
  );
}
