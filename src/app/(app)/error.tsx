"use client";

import { useEffect } from "react";
import { AlertTriangle } from "lucide-react";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="card" style={{ textAlign: "center", padding: 40 }}>
      <span
        className="ic"
        style={{ margin: "0 auto 12px", ["--c" as string]: "#F05270" }}
      >
        <AlertTriangle />
      </span>
      <h1 style={{ fontSize: 20 }}>مشکلی در بارگذاری این بخش پیش آمد</h1>
      <p className="muted" style={{ marginTop: 6 }}>
        دوباره تلاش کن؛ اگر خطا ادامه داشت، اتصال پایگاه داده را بررسی کن.
      </p>
      <button type="button" className="btn" onClick={reset} style={{ marginTop: 16 }}>
        تلاش دوباره
      </button>
    </div>
  );
}
