"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-errors";
import { Field } from "@/components/ui/Field";
import { PasswordInput } from "@/components/ui/PasswordInput";

export function ResetPasswordForm({
  token,
  errorCode,
}: {
  token?: string;
  errorCode?: string;
}) {
  const [pending, startTransition] = useTransition();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const linkInvalid = !token || Boolean(errorCode);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError("رمز عبور باید حداقل ۸ کاراکتر باشد");
      return;
    }
    if (password !== confirm) {
      setError("رمز عبور و تکرار آن یکسان نیست");
      return;
    }

    startTransition(async () => {
      const result = await authClient.resetPassword({
        newPassword: password,
        token,
      });

      if (result.error) {
        setError(authErrorMessage(result.error.message));
        return;
      }

      setDone(true);
    });
  }

  if (linkInvalid) {
    return (
      <div className="auth-card">
        <h1>لینک بازیابی معتبر نیست</h1>
        <p>
          این لینک منقضی شده یا قبلاً استفاده شده است. برای گرفتن لینک تازه،
          دوباره درخواست بده.
        </p>

        <div className="alert" role="alert">
          <AlertTriangle />
          <span>هر لینک فقط یک‌بار کار می‌کند و یک ساعت اعتبار دارد.</span>
        </div>

        <Link className="btn" href="/forgot-password" style={{ marginTop: 16 }}>
          گرفتن لینک جدید
        </Link>

        <p className="alt">
          <Link href="/login">بازگشت به ورود</Link>
        </p>
      </div>
    );
  }

  if (done) {
    return (
      <div className="auth-card">
        <h1>رمز عبور تغییر کرد</h1>
        <p>از این به بعد با رمز جدید وارد حساب MyFin شو.</p>

        <div className="alert ok" role="status">
          <CheckCircle2 />
          <span>
            برای امنیت بیشتر، همهٔ نشست‌های قبلی این حساب بسته شدند.
          </span>
        </div>

        <Link className="btn" href="/login" style={{ marginTop: 16 }}>
          ورود با رمز جدید
        </Link>
      </div>
    );
  }

  return (
    <div className="auth-card">
      <h1>تعیین رمز عبور جدید</h1>
      <p>یک رمز تازه و متفاوت از رمز قبلی انتخاب کن.</p>

      <form onSubmit={submit} noValidate>
        <Field label="رمز عبور جدید" htmlFor="reset-password" hint="حداقل ۸ کاراکتر">
          <PasswordInput
            id="reset-password"
            label="رمز عبور جدید"
            value={password}
            onChange={setPassword}
            placeholder="••••••••"
            autoComplete="new-password"
          />
        </Field>

        <Field label="تکرار رمز عبور جدید" htmlFor="reset-confirm">
          <PasswordInput
            id="reset-confirm"
            label="تکرار رمز عبور جدید"
            value={confirm}
            onChange={setConfirm}
            placeholder="••••••••"
            autoComplete="new-password"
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
          ذخیرهٔ رمز جدید
        </button>
      </form>

      <p className="alt">
        <Link href="/forgot-password">درخواست لینک تازه</Link>
      </p>
    </div>
  );
}
