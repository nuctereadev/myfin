"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Sparkles } from "lucide-react";
import { updatePlatformSettings } from "@/lib/admin-actions";
import { useToast } from "@/components/providers/ToastProvider";

const PRESETS = [0, 7, 14, 30, 90];

function faNumber(value: number) {
  return value.toLocaleString("fa-IR");
}

export function TrialSettingsForm({ initialDays }: { initialDays: number }) {
  const [days, setDays] = useState(initialDays);
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();
  const router = useRouter();

  const custom = !PRESETS.includes(days);
  const changed = days !== initialDays;

  function save() {
    startTransition(async () => {
      try {
        const result = await updatePlatformSettings({ trialDays: days });
        toast(
          result.ok ? "تنظیمات اشتراک آزمایشی ذخیره شد" : result.error,
          result.ok ? "success" : "error",
        );
        if (result.ok) router.refresh();
      } catch (error) {
        console.error(error);
        toast("ذخیره نشد؛ دوباره تلاش کنید.", "error");
      }
    });
  }

  return (
    <div className="trial-form">
      <div className="trial-presets" role="group" aria-label="مدت اشتراک آزمایشی">
        {PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            className={`trial-preset${days === preset ? " on" : ""}`}
            aria-pressed={days === preset}
            disabled={pending}
            onClick={() => setDays(preset)}
          >
            {preset === 0 ? "بدون آزمایشی" : `${faNumber(preset)} روز`}
            {days === preset ? <Check /> : null}
          </button>
        ))}
      </div>

      <label className="trial-custom">
        <span>یا تعداد دلخواه (روز)</span>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={365}
          step={1}
          value={days}
          disabled={pending}
          onChange={(event) => {
            const next = Number(event.target.value);
            setDays(Number.isFinite(next) ? Math.min(365, Math.max(0, Math.trunc(next))) : 0);
          }}
          aria-label="تعداد روز اشتراک آزمایشی"
        />
      </label>

      <p className="trial-preview">
        <Sparkles aria-hidden="true" />
        {days > 0
          ? `هر کاربر جدید ${faNumber(days)} روز اشتراک حرفه‌ای رایگان می‌گیرد.`
          : "حساب‌های جدید بدون اشتراک حرفه‌ای ساخته می‌شوند."}
      </p>

      <button
        type="button"
        className="btn trial-save"
        disabled={pending || !changed}
        onClick={save}
      >
        {pending ? "در حال ذخیره…" : changed ? "ذخیرهٔ تنظیمات" : "ذخیره شد"}
      </button>

      {custom ? (
        <small className="trial-hint">
          مقادیر مجاز ۰ تا ۳۶۵ روز است؛ ۰ یعنی هیچ اشتراک آزمایشی ساخته نشود.
        </small>
      ) : null}
    </div>
  );
}
