import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldCheck, Sparkles, TrendingUp } from "lucide-react";
import { getOptionalUser } from "@/lib/session";
import { LogoMark, WalletArt } from "@/components/brand/Brand";

export default async function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getOptionalUser();
  if (user) redirect("/dashboard");

  return (
    <div className="auth">
      <aside className="auth-art">
        <div className="brand">
          <LogoMark />
          MyFin
        </div>
        <h2>مالی شخصی‌ات را ساده، شفاف و دقیق مدیریت کن.</h2>
        <p>
          همه تراکنش‌ها، پرداخت‌ها، بودجه‌ها، اهداف و سرمایه‌گذاری‌ها در یک داشبورد
          فارسی و امن. هر عددی که می‌بینی از داده‌های واقعی خودت ساخته شده است.
        </p>
        <ul>
          <li>
            <ShieldCheck />
            حساب اختصاصی و داده‌های کاملاً جدا برای هر کاربر
          </li>
          <li>
            <TrendingUp />
            گزارش‌های دقیق درآمد، هزینه و پس‌انداز
          </li>
          <li>
            <Sparkles />
            شروع از صفر، بدون هیچ داده نمایشی
          </li>
        </ul>
        <WalletArt className="auth-wallet" />
      </aside>

      <div className="auth-form">
        <div style={{ width: "100%", maxWidth: 420 }}>
          <Link className="auth-mob" href="/">
            <LogoMark />
            MyFin
          </Link>
          {children}
        </div>
      </div>
    </div>
  );
}
