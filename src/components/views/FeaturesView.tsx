"use client";

import Link from "next/link";
import { ArrowLeft, Info, SlidersHorizontal } from "lucide-react";
import { useAdapterQuery } from "@/lib/local/use-local-query";
import { getLocalClientStore } from "@/lib/local/client-store";
import type { FeaturePreferences } from "@/lib/feature-defs";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { FeatureManager } from "@/components/settings/FeatureManager";

export function FeaturesView({
  initialPreferences,
}: {
  initialPreferences?: FeaturePreferences;
} = {}) {
  const { data: preferences, error, loading } = useAdapterQuery(
    initialPreferences,
    async () => {
      const store = await getLocalClientStore();
      return store.settings.getFeaturePreferences();
    },
    [],
  );

  if (error) {
    return (
      <div className="card flat" style={{ padding: 16 }}>
        <p className="muted">{error}</p>
      </div>
    );
  }
  if (loading || !preferences) return null;

  if (preferences.plan !== "PRO") {
    return (
      <div>
        <PageHeader
          title="مدیریت امکانات"
          subtitle="مدیریت امکانات ویژه نسخه حرفه‌ای است."
        />
        <div className="card flat">
          <EmptyState
            icon="SlidersHorizontal"
            title="مدیریت امکانات ویژه نسخه حرفه‌ای است"
            description="برای شخصی‌سازی منو و فعال یا غیرفعال‌کردن ماژول‌ها، اشتراک حرفه‌ای را فعال کنید."
            action={
              <Link className="btn" href="/billing">
                مشاهده اشتراک
              </Link>
            }
          />
        </div>
      </div>
    );
  }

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
