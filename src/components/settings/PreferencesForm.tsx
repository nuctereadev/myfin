"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updatePreferences } from "@/lib/actions";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { FormAlert } from "@/components/forms/formUtils";

interface Prefs {
  currency: "TOMAN" | "RIAL";
  hideBalance: boolean;
  dashboardBalanceMode: string;
  reduceMotion: boolean;
  notifyPayments: boolean;
  notifyWeekly: boolean;
  notifyGoals: boolean;
}

const TOGGLES: {
  key: keyof Omit<Prefs, "currency" | "dashboardBalanceMode">;
  label: string;
  hint: string;
}[] = [
  {
    key: "hideBalance",
    label: "پنهان کردن موجودی به‌صورت پیش‌فرض",
    hint: "موجودی داشبورد با علامت مخفی نمایش داده می‌شود.",
  },
  {
    key: "reduceMotion",
    label: "کاهش انیمیشن‌ها",
    hint: "برای راحتی بیشتر، حرکت‌ها و انیمیشن‌های رابط کم می‌شود.",
  },
  {
    key: "notifyPayments",
    label: "یادآوری پرداخت‌های نزدیک",
    hint: "پرداخت‌های هفت روز آینده و سررسیدگذشته در اعلان‌ها دیده می‌شوند.",
  },
  {
    key: "notifyGoals",
    label: "اعلان تکمیل اهداف",
    hint: "وقتی پس‌انداز یک هدف کامل شد، اعلان نمایش داده می‌شود.",
  },
  {
    key: "notifyWeekly",
    label: "یادآوری هفتگی بررسی مالی",
    hint: "یک یادآور هفتگی برای مرور تراکنش‌ها و بودجه.",
  },
];

export function PreferencesForm({
  initial,
  wallets,
}: {
  initial: Prefs;
  wallets: { id: string; name: string; isPrimary: boolean }[];
}) {
  const { toast } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [values, setValues] = useState<Prefs>(initial);
  const [error, setError] = useState<string | null>(null);

  function toggle(key: keyof Omit<Prefs, "currency" | "dashboardBalanceMode">) {
    setValues((current) => ({ ...current, [key]: !current[key] }));
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    startTransition(async () => {
      const result = await updatePreferences(values);
      if (result.ok) {
        document.body.classList.toggle("reduce-motion", values.reduceMotion);
        toast("تنظیمات ذخیره شد");
        router.refresh();
        return;
      }
      setError(result.error);
    });
  }

  return (
    <form onSubmit={submit}>
      <Field
        label="واحد نمایش مبالغ"
        htmlFor="currency"
        hint="مبالغ همیشه به تومان ذخیره می‌شوند؛ این تنظیم فقط نحوه نمایش را تغییر می‌دهد."
      >
        <select
          id="currency"
          value={values.currency}
          onChange={(event) =>
            setValues((current) => ({
              ...current,
              currency: event.target.value as "TOMAN" | "RIAL",
            }))
          }
        >
          <option value="TOMAN">تومان</option>
          <option value="RIAL">ریال</option>
        </select>
      </Field>

      <Field
        label="موجودی نمایش‌داده‌شده در داشبورد"
        htmlFor="dashboard-balance-mode"
        hint="انتخاب کن کارت اصلی داشبورد جمع همه حساب‌های نقدی را نشان بدهد یا موجودی یک کیف پول مشخص را."
      >
        <select
          id="dashboard-balance-mode"
          value={values.dashboardBalanceMode}
          onChange={(event) =>
            setValues((current) => ({
              ...current,
              dashboardBalanceMode: event.target.value,
            }))
          }
        >
          <option value="TOTAL">جمع همه حساب‌های نقدی (موجودی کل)</option>
          {wallets.map((wallet) => (
            <option key={wallet.id} value={wallet.id}>
              {wallet.name}
              {wallet.isPrimary ? " (کیف پول اصلی)" : ""}
            </option>
          ))}
        </select>
      </Field>

      <div style={{ marginTop: 12 }}>
        {TOGGLES.map((item) => (
          <div className="row" key={item.key} style={{ padding: "10px 0" }}>
            <div>
              <span style={{ fontWeight: 500 }}>{item.label}</span>
              <small style={{ display: "block" }}>{item.hint}</small>
            </div>
            <span className="sw">
              <input
                type="checkbox"
                checked={values[item.key]}
                onChange={() => toggle(item.key)}
                aria-label={item.label}
              />
              <i />
            </span>
          </div>
        ))}
      </div>

      <FormAlert message={error} />

      <button type="submit" className="btn sm" disabled={pending} style={{ marginTop: 12 }}>
        {pending ? <span className="spinner" /> : null}
        ذخیره تنظیمات
      </button>
    </form>
  );
}
