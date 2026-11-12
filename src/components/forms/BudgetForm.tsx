"use client";

import { useState, useTransition } from "react";
import { saveBudget, updateBudget } from "@/lib/actions";
import { CATEGORIES, EXPENSE_CATEGORIES, type CategoryKey } from "@/lib/constants";
import {
  toDisplayInput,
  toStorageAmount,
  formatMoney,
  type Currency,
} from "@/lib/currency";
import { parseAmountInput } from "@/lib/validations";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { FormAlert, amountLabel } from "./formUtils";
import type { BudgetFormData } from "@/components/modals/types";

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
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [category, setCategory] = useState(
    initial?.category ?? EXPENSE_CATEGORIES[0] ?? "other",
  );
  const [limitAmount, setLimitAmount] = useState(
    initial ? toDisplayInput(initial.limitAmount, currency) : "",
  );

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});

    const payload = {
      category,
      limitAmount: toStorageAmount(parseAmountInput(limitAmount), currency),
    };

    startTransition(async () => {
      const result = initial
        ? await updateBudget(initial.id, payload)
        : await saveBudget(payload);

      if (result.ok) {
        toast(initial ? "بودجه به‌روزرسانی شد" : "بودجه ثبت شد");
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
          {EXPENSE_CATEGORIES.map((key) => (
            <option key={key} value={key}>
              {CATEGORIES[key as CategoryKey].label}
            </option>
          ))}
        </select>
      </Field>

      <Field
        label={amountLabel(currency)}
        htmlFor="budget-limit"
        error={errors.limitAmount}
        hint="سقف هزینه این دسته برای ماه جاری شمسی"
      >
        <input
          id="budget-limit"
          value={limitAmount}
          onChange={(event) => setLimitAmount(event.target.value)}
          inputMode="numeric"
          placeholder="۰"
          dir="ltr"
          style={{ textAlign: "end" }}
        />
      </Field>

      {initial ? (
        <p className="muted" style={{ fontSize: 12 }}>
          سقف فعلی: {formatMoney(initial.limitAmount, currency)} {""}
        </p>
      ) : null}

      <FormAlert message={error} />

      <button type="submit" className="btn" disabled={pending}>
        {pending ? <span className="spinner" /> : null}
        {initial ? "ذخیره تغییرات" : "ثبت بودجه"}
      </button>
    </form>
  );
}
