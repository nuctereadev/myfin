"use client";

import { useState, useTransition } from "react";
import { useDataAdapter } from "@/lib/adapter/context";
import { PAYMENT_KINDS, type PaymentKind } from "@/lib/constants";
import { todayInput } from "@/lib/format";
import { toDisplayInput, toStorageAmount, type Currency } from "@/lib/currency";
import { parseAmountInput } from "@/lib/validations";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { AmountInput } from "@/components/ui/AmountInput";
import { JalaliDateInput } from "@/components/ui/JalaliDateInput";
import { FormAlert, amountLabel } from "./formUtils";
import type { PaymentFormData } from "@/components/modals/types";

export function PaymentForm({
  initial,
  currency,
  onDone,
}: {
  initial?: PaymentFormData;
  currency: Currency;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const adapter = useDataAdapter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [title, setTitle] = useState(initial?.title ?? "");
  const [amount, setAmount] = useState(
    initial ? toDisplayInput(initial.amount, currency) : "",
  );
  const [dueDate, setDueDate] = useState(initial?.dueDate ?? todayInput());
  const [kind, setKind] = useState<PaymentKind>(initial?.kind ?? "BILL");
  const [recurring, setRecurring] = useState(initial?.recurring ?? false);
  const [note, setNote] = useState(initial?.note ?? "");

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});

    const payload = {
      title,
      amount: toStorageAmount(parseAmountInput(amount), currency),
      dueDate,
      kind,
      recurring,
      note,
    };

    startTransition(async () => {
      const result = initial
        ? await adapter.payments.update(initial.id, payload)
        : await adapter.payments.create(payload);

      if (result.ok) {
        toast(initial ? "پرداخت ویرایش شد" : "پرداخت ثبت شد");
        onDone();
        return;
      }
      setError(result.error);
      setErrors(result.fieldErrors ?? {});
    });
  }

  return (
    <form onSubmit={submit} noValidate>
      <Field label="عنوان" htmlFor="pay-title" error={errors.title}>
        <input
          id="pay-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="مثلاً قسط بیمه"
          autoComplete="off"
        />
      </Field>

      <Field label={amountLabel(currency)} htmlFor="pay-amount" error={errors.amount}>
        <AmountInput id="pay-amount" value={amount} onChange={setAmount} />
      </Field>

      <Field label="سررسید (شمسی)" htmlFor="pay-due" error={errors.dueDate}>
        <JalaliDateInput id="pay-due" value={dueDate} onChange={setDueDate} />
      </Field>

      <Field label="نوع" htmlFor="pay-kind" error={errors.kind}>
        <select
          id="pay-kind"
          value={kind}
          onChange={(event) => setKind(event.target.value as PaymentKind)}
        >
          {Object.entries(PAYMENT_KINDS).map(([value, option]) => (
            <option key={value} value={value}>
              {option.label}
            </option>
          ))}
        </select>
      </Field>

      <Field label="تکرار خودکار">
        <div className="row" style={{ padding: "4px 0" }}>
          <span>یادآوری این پرداخت در دوره‌های بعد</span>
          <span className="sw">
            <input
              type="checkbox"
              checked={recurring}
              onChange={(event) => setRecurring(event.target.checked)}
              aria-label="پرداخت تکرارشونده"
            />
            <i />
          </span>
        </div>
      </Field>

      <Field label="یادداشت (اختیاری)" htmlFor="pay-note" error={errors.note}>
        <textarea
          id="pay-note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={2}
        />
      </Field>

      <FormAlert message={error} />

      <button type="submit" className="btn" disabled={pending}>
        {pending ? <span className="spinner" /> : null}
        {initial ? "ذخیره تغییرات" : "ثبت پرداخت"}
      </button>
    </form>
  );
}
