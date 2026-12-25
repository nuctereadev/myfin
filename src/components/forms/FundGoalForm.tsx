"use client";

import { useState, useTransition } from "react";
import { useDataAdapter } from "@/lib/adapter/context";
import { formatMoney, toStorageAmount, type Currency } from "@/lib/currency";
import { parseAmountInput } from "@/lib/validations";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { AmountInput } from "@/components/ui/AmountInput";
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
  const adapter = useDataAdapter();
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
      direction: data.direction ?? "DEPOSIT",
    };

    startTransition(async () => {
      const result = await adapter.goals.addFunds(payload);
      if (result.ok) {
        toast(
          data.direction === "WITHDRAW"
            ? "برداشت از هدف ثبت شد"
            : "پس‌انداز هدف ثبت شد",
        );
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
          {data.direction === "WITHDRAW"
            ? `پس‌انداز قابل برداشت «${data.title}»: ${formatMoney(
                data.saved ?? 0,
                currency,
              )} تومان`
            : `باقی‌مانده تا «${data.title}»: ${formatMoney(
                data.remaining,
                currency,
              )} تومان`}
        </span>
      </div>

      <Field label={amountLabel(currency)} htmlFor="fund-amount" error={errors.amount}>
        <AmountInput
          id="fund-amount"
          value={amount}
          onChange={setAmount}
          autoFocus
        />
      </Field>

      <FormAlert message={error} />

      <button type="submit" className="btn" disabled={pending}>
        {pending ? <span className="spinner" /> : null}
        {data.direction === "WITHDRAW" ? "ثبت برداشت" : "ثبت پس‌انداز"}
      </button>
    </form>
  );
}
