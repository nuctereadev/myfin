"use client";

import { useState, useTransition } from "react";
import { createPayment, updatePayment } from "@/lib/actions";
import { todayInput } from "@/lib/format";
import { toDisplayInput, toStorageAmount, type Currency } from "@/lib/currency";
import { parseAmountInput } from "@/lib/validations";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { DateHint, FormAlert, amountLabel } from "./formUtils";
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
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [title, setTitle] = useState(initial?.title ?? "");
  const [amount, setAmount] = useState(
    initial ? toDisplayInput(initial.amount, currency) : "",
  );
  const [dueDate, setDueDate] = useState(initial?.dueDate ?? todayInput());
  const [kind, setKind] = useState<"BILL" | "DEBT">(initial?.kind ?? "BILL");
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
      note,
    };

    startTransition(async () => {
      const result = initial
        ? await updatePayment(initial.id, payload)
        : await createPayment(payload);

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
        <input
          id="pay-amount"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          inputMode="numeric"
          placeholder="۰"
          dir="ltr"
          style={{ textAlign: "end" }}
        />
      </Field>

      <Field label="سررسید" htmlFor="pay-due" error={errors.dueDate} hint={<DateHint value={dueDate} />}>
        <input
          id="pay-due"
          type="date"
          value={dueDate}
          onChange={(event) => setDueDate(event.target.value)}
        />
      </Field>

      <Field label="نوع" htmlFor="pay-kind" error={errors.kind}>
        <select
          id="pay-kind"
          value={kind}
          onChange={(event) => setKind(event.target.value as "BILL" | "DEBT")}
        >
          <option value="BILL">قبض و پرداخت</option>
          <option value="DEBT">بدهی</option>
        </select>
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
