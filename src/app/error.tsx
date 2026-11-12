"use client";

import { useEffect } from "react";

export default function GlobalError({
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
    <div className="auth-form" style={{ minHeight: "100vh" }}>
      <div className="auth-card">
        <h1>خطایی رخ داد</h1>
        <p>در پردازش درخواست شما مشکلی پیش آمد. می‌توانید دوباره تلاش کنید.</p>
        <button type="button" className="btn" onClick={reset} style={{ width: "100%" }}>
          تلاش دوباره
        </button>
      </div>
    </div>
  );
}
