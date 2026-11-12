"use client";

import { useState, useTransition } from "react";
import { addGoalFunds } from "@/lib/actions";
import { formatMoney, toStorageAmount, type Currency } from "@/lib/currency";
import { parseAmountInput } from "@/lib/validations";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { FormAlert, amountLabel } from "./formUtils";
import type { FundFormData } from "@/components/modals/types";

export function FundGoalForm({
  data,
  currency,
  onDone,
}: {
  data: FundFormData;
  currency: Currency;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [amount, setAmount] = useState("");

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});

    const payload = {
      goalId: data.goalId,
      amount: toStorageAmount(parseAmountInput(amount), currency),
    };

    startTransition(async () => {
      const result = await addGoalFunds(payload);
      if (result.ok) {
        toast("پس‌انداز هدف ثبت شد");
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
          باقی‌مانده تا «{data.title}»: {formatMoney(data.remaining, currency)} تومان
        </span>
      </div>

      <Field label={amountLabel(currency)} htmlFor="fund-amount" error={errors.amount}>
        <input
          id="fund-amount"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          inputMode="numeric"
          placeholder="۰"
          dir="ltr"
          style={{ textAlign: "end" }}
          autoFocus
        />
      </Field>

      <FormAlert message={error} />

      <button type="submit" className="btn" disabled={pending}>
        {pending ? <span className="spinner" /> : null}
        ثبت پس‌انداز
      </button>
    </form>
  );
}
