"use client";

import { useState, useTransition } from "react";
import { Lock, ExternalLink } from "lucide-react";
import { useDataAdapter } from "@/lib/adapter/context";
import { useToast } from "@/components/providers/ToastProvider";
import { NamedIcon } from "@/components/ui/Icon";
import type { FeatureState } from "@/lib/feature-defs";

const CATEGORY_LABELS: Record<string, string> = {
  core: "امکانات پایه",
  wallets: "کیف پول و اسناد",
  planning: "برنامه‌ریزی مالی",
  reports: "گزارش و خروجی",
};

const CATEGORY_ORDER = ["core", "wallets", "planning", "reports"];

export function FeatureManager({ features }: { features: FeatureState[] }) {
  const { toast } = useToast();
  const adapter = useDataAdapter();
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<Record<string, boolean>>(
    Object.fromEntries(features.map((feature) => [feature.key, feature.enabled])),
  );
  const [busy, setBusy] = useState<string | null>(null);

  function handleChange(feature: FeatureState, next: boolean) {
    if (feature.lockedByPlan) {
      toast("این امکان ویژه نسخه حرفه‌ای است", "error");
      return;
    }
    setBusy(feature.key);
    startTransition(async () => {
      const result = await adapter.settings.toggleFeature({ key: feature.key, enabled: next });
      if (result.ok) {
        setState((prev) => ({ ...prev, [feature.key]: next }));
        adapter.refresh();
        toast(
          next ? `«${feature.title}» فعال شد` : `«${feature.title}» غیرفعال شد`,
          "success",
        );
      } else {
        toast(result.error ?? "تغییر اعمال نشد", "error");
      }
      setBusy(null);
    });
  }

  return (
    <div className="fm">
      {CATEGORY_ORDER.map((category) => {
        const group = features.filter((feature) => feature.category === category);
        if (group.length === 0) return null;
        return (
          <section className="card flat fm-section" key={category}>
            <h3 className="fm-cat">{CATEGORY_LABELS[category] ?? category}</h3>
            <ul className="fm-list">
              {group.map((feature) => {
                const enabled = state[feature.key];
                const locked = feature.lockedByPlan;
                return (
                  <li className="fm-item" key={feature.key}>
                    <span className={`fm-icon${enabled ? " on" : ""}`}>
                      <NamedIcon name={feature.icon} />
                    </span>
                    <div className="fm-body">
                      <div className="fm-title">
                        <b>{feature.title}</b>
                        {feature.label ? (
                          <span className="fm-en">{feature.label}</span>
                        ) : null}
                        {locked ? (
                          <span className="pill p">
                            <Lock size={11} />
                            Pro
                          </span>
                        ) : null}
                      </div>
                      <p className="fm-desc">{feature.description}</p>
                      {feature.href && enabled && !locked ? (
                        <a className="fm-link" href={feature.href}>
                          رفتن به بخش مربوطه
                          <ExternalLink size={12} />
                        </a>
                      ) : null}
                    </div>
                    <span className="sw">
                      <input
                        type="checkbox"
                        checked={enabled}
                        disabled={pending || busy === feature.key || locked}
                        aria-label={`فعال/غیرفعال کردن ${feature.title}`}
                        onChange={() => handleChange(feature, !enabled)}
                      />
                      <i />
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
