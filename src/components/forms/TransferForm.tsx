"use client";

import { useState, useTransition } from "react";
import { useDataAdapter } from "@/lib/adapter/context";
import { toStorageAmount, type Currency } from "@/lib/currency";
import { parseAmountInput } from "@/lib/validations";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { AmountInput } from "@/components/ui/AmountInput";
import { FormAlert, amountLabel } from "./formUtils";
import type { TransferFormData } from "@/components/modals/types";

export function TransferForm({
  data,
  currency,
  onDone,
}: {
  data: TransferFormData;
  currency: Currency;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const adapter = useDataAdapter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const from = data.budgets.find((budget) => budget.id === data.fromBudgetId);
  const targets = data.budgets.filter((budget) => budget.id !== data.fromBudgetId);
  const [toBudgetId, setToBudgetId] = useState(targets[0]?.id ?? "");
  const [amount, setAmount] = useState("");

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});

    startTransition(async () => {
      const result = await adapter.budgets.transferFunds({
        fromBudgetId: data.fromBudgetId,
        toBudgetId,
        amount: toStorageAmount(parseAmountInput(amount), currency),
      });
      if (result.ok) {
        toast("انتقال انجام شد");
        onDone();
        return;
      }
      setError(result.error);
      setErrors(result.fieldErrors ?? {});
    });
  }

  if (!from || targets.length === 0) {
    return (
      <div className="alert">
        <span>برای انتقال، حداقل دو بودجه فعال لازم است.</span>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate>
      <p className="muted" style={{ fontSize: 12.5, lineHeight: 2 }}>
        انتقال از «{from.label}» با باقی‌مانده {from.remaining.toLocaleString("fa-IR")}{" "}
        واحد. انتقال بین بودجه‌ها درآمد یا هزینه ایجاد نمی‌کند.
      </p>

      <Field label="بودجه مقصد" htmlFor="transfer-to" error={errors.toBudgetId}>
        <select
          id="transfer-to"
          value={toBudgetId}
          onChange={(event) => setToBudgetId(event.target.value)}
        >
          {targets.map((budget) => (
            <option key={budget.id} value={budget.id}>
              {budget.label}
            </option>
          ))}
        </select>
      </Field>

      <Field
        label={amountLabel(currency)}
        htmlFor="transfer-amount"
        error={errors.amount}
      >
        <AmountInput
          id="transfer-amount"
          value={amount}
          onChange={setAmount}
          autoFocus
        />
      </Field>

      <FormAlert message={error} />

      <button type="submit" className="btn" disabled={pending}>
        {pending ? <span className="spinner" /> : null}
        انتقال مبلغ
      </button>
    </form>
  );
}
