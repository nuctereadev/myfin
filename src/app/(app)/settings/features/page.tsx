import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Info, SlidersHorizontal } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { getFeaturePreferences } from "@/lib/features";
import { PageHeader } from "@/components/ui/PageHeader";
import { FeatureManager } from "@/components/settings/FeatureManager";

export const metadata: Metadata = {
  title: "مدیریت امکانات",
};

export default async function FeatureManagementPage() {
  const { user } = await requireUser();
  const { entitlements } = await getEntitlements(user.id, user.role);
  // Feature Management is a Pro-exclusive capability.
  if (entitlements.plan !== "PRO") redirect("/settings");
  const preferences = await getFeaturePreferences(user.id, entitlements.plan);

  const activeCount = preferences.features.filter((feature) => feature.enabled).length;

  return (
    <div>
      <PageHeader
        title="مدیریت امکانات"
        subtitle="داشبورد و منوی خود را شخصی‌سازی کنید؛ امکانات غیرفعال فقط پنهان می‌شوند و داده‌ها دست‌نخورده می‌مانند."
      />

      <div className="fm-toolbar">
        <Link className="btn ghost sm" href="/settings">
          <ArrowLeft size={15} />
          بازگشت به تنظیمات
        </Link>
        <span className="fm-count">
          <SlidersHorizontal size={14} />
          {activeCount} از {preferences.features.length} امکان فعال است
        </span>
      </div>

      <FeatureManager features={preferences.features} />

      <p className="fm-note">
        <Info size={14} />
        غیرفعال‌کردن یک امکان فقط آن را از منو و داشبورد پنهان می‌کند؛ داده‌ها و
        سوابق مالی شما همیشه دست‌نخورده باقی می‌مانند.
      </p>
    </div>
  );
}
