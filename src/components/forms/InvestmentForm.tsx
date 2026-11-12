"use client";

import { useState, useTransition } from "react";
import { createInvestment, updateInvestment } from "@/lib/actions";
import {
  INVESTMENT_KINDS,
  INVESTMENT_KIND_KEYS,
  type InvestmentKind,
} from "@/lib/constants";
import { todayInput } from "@/lib/format";
import { toDisplayInput, toStorageAmount, type Currency } from "@/lib/currency";
import { parseAmountInput } from "@/lib/validations";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { DateHint, FormAlert, amountLabel } from "./formUtils";
import type { InvestmentFormData } from "@/components/modals/types";

export function InvestmentForm({
  initial,
  currency,
  onDone,
}: {
  initial?: InvestmentFormData;
  currency: Currency;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [name, setName] = useState(initial?.name ?? "");
  const [kind, setKind] = useState<InvestmentKind>(initial?.kind ?? "GOLD");
  const [amountInvested, setAmountInvested] = useState(
    initial ? toDisplayInput(initial.amountInvested, currency) : "",
  );
  const [currentValue, setCurrentValue] = useState(
    initial ? toDisplayInput(initial.currentValue, currency) : "",
  );
  const [purchasedAt, setPurchasedAt] = useState(initial?.purchasedAt ?? todayInput());
  const [note, setNote] = useState(initial?.note ?? "");

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});

    const payload = {
      name,
      kind,
      amountInvested: toStorageAmount(parseAmountInput(amountInvested), currency),
      currentValue: toStorageAmount(parseAmountInput(currentValue), currency),
      purchasedAt,
      note,
    };

    startTransition(async () => {
      const result = initial
        ? await updateInvestment(initial.id, payload)
        : await createInvestment(payload);

      if (result.ok) {
        toast(initial ? "سرمایه‌گذاری ویرایش شد" : "سرمایه‌گذاری ثبت شد");
        onDone();
        return;
      }
      setError(result.error);
      setErrors(result.fieldErrors ?? {});
    });
  }

  return (
    <form onSubmit={submit} noValidate>
      <Field label="نام دارایی" htmlFor="inv-name" error={errors.name}>
        <input
          id="inv-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="مثلاً سکه طلا"
          autoComplete="off"
        />
      </Field>

      <Field label="نوع" htmlFor="inv-kind" error={errors.kind}>
        <select
          id="inv-kind"
          value={kind}
          onChange={(event) => setKind(event.target.value as InvestmentKind)}
        >
          {INVESTMENT_KIND_KEYS.map((key) => (
            <option key={key} value={key}>
              {INVESTMENT_KINDS[key].label}
            </option>
          ))}
        </select>
      </Field>

      <Field
        label={`مبلغ سرمایه‌گذاری (${currency === "RIAL" ? "ریال" : "تومان"})`}
        htmlFor="inv-invested"
        error={errors.amountInvested}
      >
        <input
          id="inv-invested"
          value={amountInvested}
          onChange={(event) => setAmountInvested(event.target.value)}
          inputMode="numeric"
          placeholder="۰"
          dir="ltr"
          style={{ textAlign: "end" }}
        />
      </Field>

      <Field
        label={amountLabel(currency).replace("مبلغ", "ارزش فعلی")}
        htmlFor="inv-value"
        error={errors.currentValue}
      >
        <input
          id="inv-value"
          value={currentValue}
          onChange={(event) => setCurrentValue(event.target.value)}
          inputMode="numeric"
          placeholder="۰"
          dir="ltr"
          style={{ textAlign: "end" }}
        />
      </Field>

      <Field
        label="تاریخ خرید"
        htmlFor="inv-date"
        error={errors.purchasedAt}
        hint={<DateHint value={purchasedAt} />}
      >
        <input
          id="inv-date"
          type="date"
          value={purchasedAt}
          onChange={(event) => setPurchasedAt(event.target.value)}
        />
      </Field>

      <Field label="یادداشت (اختیاری)" htmlFor="inv-note" error={errors.note}>
        <textarea
          id="inv-note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={2}
        />
      </Field>

      <FormAlert message={error} />

      <button type="submit" className="btn" disabled={pending}>
        {pending ? <span className="spinner" /> : null}
        {initial ? "ذخیره تغییرات" : "ثبت سرمایه‌گذاری"}
      </button>
    </form>
  );
}
