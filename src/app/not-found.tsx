import Link from "next/link";

export default function NotFound() {
  return (
    <div className="auth-form" style={{ minHeight: "100vh" }}>
      <div className="auth-card">
        <h1>صفحه پیدا نشد</h1>
        <p>نشانی‌ای که باز کردید وجود ندارد یا جابه‌جا شده است.</p>
        <Link href="/dashboard" className="btn" style={{ width: "100%" }}>
          بازگشت به داشبورد
        </Link>
      </div>
    </div>
  );
}
