"use client";

import { useState, useTransition } from "react";
import { useDataAdapter } from "@/lib/adapter/context";
import { formatMoney, toStorageAmount, type Currency } from "@/lib/currency";
import { parseAmountInput } from "@/lib/validations";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { AmountInput } from "@/components/ui/AmountInput";
import { FormAlert, amountLabel } from "./formUtils";
import type { PayPaymentFormData } from "@/components/modals/types";

export function PayPaymentForm({
  data,
  currency,
  onDone,
}: {
  data: PayPaymentFormData;
  currency: Currency;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const adapter = useDataAdapter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [amount, setAmount] = useState(String(data.remaining));

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});

    startTransition(async () => {
      const result = await adapter.payments.pay(data.id, {
        amount: toStorageAmount(parseAmountInput(amount), currency),
      });
      if (result.ok) {
        toast("پرداخت ثبت شد");
        onDone();
        return;
      }
      setError(result.error);
      setErrors(result.fieldErrors ?? {});
    });
  }

  return (
    <form onSubmit={submit} noValidate>
      <div className="alert ok" style={{ marginBottom: 4 }}>
        <span>
          مانده «{data.title}»: {formatMoney(data.remaining, currency)} تومان
        </span>
      </div>

      <Field
        label={amountLabel(currency)}
        htmlFor="pay-now-amount"
        error={errors.amount}
        hint="می‌توانید بخشی از مبلغ را پرداخت کنید (ویژه اشتراک حرفه‌ای)"
      >
        <AmountInput
          id="pay-now-amount"
          value={amount}
          onChange={setAmount}
          autoFocus
        />
      </Field>

      <FormAlert message={error} />

      <button type="submit" className="btn" disabled={pending}>
        {pending ? <span className="spinner" /> : null}
        ثبت پرداخت
      </button>
    </form>
  );
}
