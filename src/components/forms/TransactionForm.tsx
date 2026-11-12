"use client";

import { useState, useTransition } from "react";
import { createTransaction, updateTransaction } from "@/lib/actions";
import {
  CATEGORIES,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  type CategoryKey,
} from "@/lib/constants";
import { todayInput } from "@/lib/format";
import { toDisplayInput, toStorageAmount } from "@/lib/currency";
import type { Currency } from "@/lib/currency";
import { parseAmountInput } from "@/lib/validations";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { DateHint, FormAlert, amountLabel } from "./formUtils";
import type { TransactionFormData } from "@/components/modals/types";

export function TransactionForm({
  initial,
  currency,
  onDone,
}: {
  initial?: TransactionFormData;
  currency: Currency;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [type, setType] = useState<"INCOME" | "EXPENSE">(initial?.type ?? "EXPENSE");
  const [category, setCategory] = useState<string>(
    initial?.category ?? EXPENSE_CATEGORIES[0] ?? "other",
  );
  const [title, setTitle] = useState(initial?.title ?? "");
  const [amount, setAmount] = useState(
    initial ? toDisplayInput(initial.amount, currency) : "",
  );
  const [date, setDate] = useState(initial?.date ?? todayInput());
  const [note, setNote] = useState(initial?.note ?? "");

  const categories = type === "INCOME" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

  function changeType(next: "INCOME" | "EXPENSE") {
    setType(next);
    const list = next === "INCOME" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
    setCategory(list[0] ?? "other");
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});

    const parsedAmount = parseAmountInput(amount);
    const payload = {
      title,
      amount: toStorageAmount(parsedAmount, currency),
      type,
      category,
      date,
      note,
    };

    startTransition(async () => {
      const result = initial
        ? await updateTransaction(initial.id, payload)
        : await createTransaction(payload);

      if (result.ok) {
        toast(initial ? "تراکنش ویرایش شد" : "تراکنش ثبت شد");
        onDone();
        return;
      }
      setError(result.error);
      setErrors(result.fieldErrors ?? {});
    });
  }

  return (
    <form onSubmit={submit} noValidate>
      <Field label="نوع تراکنش">
        <div className="seg">
          <button
            type="button"
            className={`expense${type === "EXPENSE" ? " on" : ""}`}
            onClick={() => changeType("EXPENSE")}
          >
            هزینه
          </button>
          <button
            type="button"
            className={`income${type === "INCOME" ? " on" : ""}`}
            onClick={() => changeType("INCOME")}
          >
            درآمد
          </button>
        </div>
      </Field>

      <Field label="عنوان" htmlFor="tx-title" error={errors.title}>
        <input
          id="tx-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="مثلاً خرید هفتگی"
          autoComplete="off"
        />
      </Field>

      <Field label={amountLabel(currency)} htmlFor="tx-amount" error={errors.amount}>
        <input
          id="tx-amount"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          inputMode="numeric"
          placeholder="۰"
          dir="ltr"
          style={{ textAlign: "end" }}
        />
      </Field>

      <Field label="دسته‌بندی" htmlFor="tx-category" error={errors.category}>
        <select
          id="tx-category"
          value={category}
          onChange={(event) => setCategory(event.target.value)}
        >
          {categories.map((key) => (
            <option key={key} value={key}>
              {CATEGORIES[key as CategoryKey].label}
            </option>
          ))}
        </select>
      </Field>

      <Field
        label="تاریخ"
        htmlFor="tx-date"
        error={errors.date}
        hint={<DateHint value={date} />}
      >
        <input
          id="tx-date"
          type="date"
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
      </Field>

      <Field label="یادداشت (اختیاری)" htmlFor="tx-note" error={errors.note}>
        <textarea
          id="tx-note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={2}
        />
      </Field>

      <FormAlert message={error} />

      <button type="submit" className="btn" disabled={pending}>
        {pending ? <span className="spinner" /> : null}
        {initial ? "ذخیره تغییرات" : "ثبت تراکنش"}
      </button>
    </form>
  );
}
