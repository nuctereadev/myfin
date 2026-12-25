"use client";

import { useState, useTransition } from "react";
import { useDataAdapter } from "@/lib/adapter/context";
import {
  toDisplayInput,
  toStorageAmount,
  formatMoney,
  type Currency,
} from "@/lib/currency";
import { parseAmountInput } from "@/lib/validations";
import { useToast } from "@/components/providers/ToastProvider";
import { useModal } from "@/components/modals/ModalContext";
import { Field } from "@/components/ui/Field";
import { AmountInput } from "@/components/ui/AmountInput";
import { FormAlert, amountLabel } from "./formUtils";
import type { BudgetFormData, BudgetPeriodValue } from "@/components/modals/types";

const PERIODS: { value: BudgetPeriodValue; label: string }[] = [
  { value: "MONTHLY", label: "ماهانه" },
  { value: "WEEKLY", label: "هفتگی" },
  { value: "YEARLY", label: "سالانه" },
];

export function BudgetForm({
  initial,
  currency,
  onDone,
}: {
  initial?: BudgetFormData;
  currency: Currency;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const { categories } = useModal();
  const adapter = useDataAdapter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const expenseCategories = categories.filter(
    (item) =>
      item.type === "EXPENSE" &&
      (!item.excludeFromReports || item.key === initial?.category),
  );
  const [category, setCategory] = useState(
    initial?.category ?? expenseCategories[0]?.key ?? "other",
  );
  const [limitAmount, setLimitAmount] = useState(
    initial ? toDisplayInput(initial.limitAmount, currency) : "",
  );
  const [allocatedAmount, setAllocatedAmount] = useState(
    initial ? toDisplayInput(initial.allocatedAmount, currency) : "",
  );
  const [periodType, setPeriodType] = useState<BudgetPeriodValue>(
    initial?.periodType ?? "MONTHLY",
  );
  const [rollover, setRollover] = useState(initial?.rollover ?? false);
  const [isRecurring, setIsRecurring] = useState(initial?.isRecurring ?? false);
  const [note, setNote] = useState(initial?.note ?? "");

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});

    const payload = {
      category,
      limitAmount: toStorageAmount(parseAmountInput(limitAmount), currency),
      allocatedAmount: toStorageAmount(parseAmountInput(allocatedAmount), currency),
      periodType,
      rollover,
      isRecurring,
      note,
    };

    startTransition(async () => {
      const result = initial
        ? await adapter.budgets.update(initial.id, payload)
        : await adapter.budgets.save(payload);

      if (result.ok) {
        toast(initial ? "بودجه به‌روزرسانی شد" : "بودجه ساخته شد");
        onDone();
        return;
      }
      setError(result.error);
      setErrors(result.fieldErrors ?? {});
    });
  }

  return (
    <form onSubmit={submit} noValidate>
      <Field label="دسته‌بندی" htmlFor="budget-category" error={errors.category}>
        <select
          id="budget-category"
          value={category}
          onChange={(event) => setCategory(event.target.value)}
        >
          {expenseCategories.map((item) => (
            <option key={item.key} value={item.key}>
              {item.label}
            </option>
          ))}
        </select>
      </Field>

      <Field
        label={`تخصیص از موجودی آزاد (${currency === "RIAL" ? "ریال" : "تومان"})`}
        htmlFor="budget-allocated"
        error={errors.allocatedAmount}
        hint="این مبلغ از موجودی آزاد جدا می‌شود اما هزینه محسوب نمی‌شود."
      >
        <AmountInput
          id="budget-allocated"
          value={allocatedAmount}
          onChange={setAllocatedAmount}
        />
      </Field>

      <Field
        label={`سقف هشدار (${currency === "RIAL" ? "ریال" : "تومان"})`}
        htmlFor="budget-limit"
        error={errors.limitAmount}
        hint="برای هشدار نزدیک شدن به سقف استفاده می‌شود."
      >
        <AmountInput
          id="budget-limit"
          value={limitAmount}
          onChange={setLimitAmount}
        />
      </Field>

      <Field label="دوره" htmlFor="budget-period" error={errors.periodType}>
        <select
          id="budget-period"
          value={periodType}
          disabled={Boolean(initial)}
          onChange={(event) => setPeriodType(event.target.value as BudgetPeriodValue)}
        >
          {PERIODS.map((period) => (
            <option key={period.value} value={period.value}>
              {period.label}
            </option>
          ))}
        </select>
      </Field>

      <div className="row" style={{ padding: "4px 0" }}>
        <span>تکرار خودکار در دوره بعد</span>
        <span className="sw">
          <input
            type="checkbox"
            checked={isRecurring}
            onChange={(event) => setIsRecurring(event.target.checked)}
            aria-label="بودجه تکرارشونده"
          />
          <i />
        </span>
      </div>

      <div className="row" style={{ padding: "4px 0" }}>
        <span>انتقال باقی‌مانده به دوره بعد</span>
        <span className="sw">
          <input
            type="checkbox"
            checked={rollover}
            onChange={(event) => setRollover(event.target.checked)}
            aria-label="انتقال باقی‌مانده بودجه"
          />
          <i />
        </span>
      </div>

      <Field label="یادداشت (اختیاری)" htmlFor="budget-note" error={errors.note}>
        <textarea
          id="budget-note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={2}
        />
      </Field>

      {initial ? (
        <p className="muted" style={{ fontSize: 12 }}>
          تخصیص فعلی: {formatMoney(initial.allocatedAmount, currency)} — سقف:{" "}
          {formatMoney(initial.limitAmount, currency)}
        </p>
      ) : null}

      <FormAlert message={error} />

      <button type="submit" className="btn" disabled={pending}>
        {pending ? <span className="spinner" /> : null}
        {initial ? "ذخیره تغییرات" : "ساخت بودجه"}
      </button>
    </form>
  );
}
