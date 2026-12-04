import type { Metadata } from "next";
import Link from "next/link";
import { Gift } from "lucide-react";
import { requireAdmin } from "@/lib/session";
import { getTrialDays } from "@/lib/platform-settings";
import { PageHeader } from "@/components/ui/PageHeader";
import { TrialSettingsForm } from "@/components/admin/TrialSettingsForm";

export const metadata: Metadata = {
  title: "تنظیمات اشتراک",
};

export default async function AdminSettingsPage() {
  await requireAdmin();
  const trialDays = await getTrialDays();

  return (
    <div>
      <PageHeader
        title="تنظیمات اشتراک"
        subtitle="قواعد پلتفرم برای اشتراک حرفه‌ای؛ روی حساب‌های جدید اعمال می‌شود."
        actions={
          <Link className="btn ghost" href="/admin">
            بازگشت به کاربران
          </Link>
        }
      />

      <section className="card flat admin-settings">
        <div className="admin-settings-head">
          <span className="admin-settings-ic">
            <Gift />
          </span>
          <div>
            <h3>اشتراک آزمایشی هنگام ثبت‌نام</h3>
            <p>تعیین کن هر کاربر تازه چند روز امکان حرفه‌ای رایگان داشته باشد.</p>
          </div>
        </div>

        <TrialSettingsForm initialDays={trialDays} />

        <p className="admin-settings-note">
          این تنظیم فقط برای حساب‌هایی اعمال می‌شود که بعد از ذخیره ثبت‌نام کنند؛
          اشتراک‌های موجود دست‌نخورده می‌مانند. برای اعطا یا تمدید دستی، از پاپ‌اور
          «مدیریت» در فهرست کاربران استفاده کن.
        </p>
      </section>
    </div>
  );
}
