"use client";

export default function MobileError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="page">
      <div className="card flat">
        <p className="muted" style={{ padding: 16 }}>
          خطای اجرای برنامه: {error?.message ?? "نامشخص"}
        </p>
        <button
          type="button"
          className="btn ghost"
          style={{ margin: 16 }}
          onClick={() => reset()}
        >
          تلاش مجدد
        </button>
      </div>
    </div>
  );
}
