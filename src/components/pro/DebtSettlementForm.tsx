"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { collectReceivable, payDebt } from "@/lib/pro-actions";
import { todayInput } from "@/lib/format";
import { formatMoney, toStorageAmount, type Currency } from "@/lib/currency";
import { parseAmountInput } from "@/lib/validations";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { AmountInput } from "@/components/ui/AmountInput";
import { JalaliDateInput } from "@/components/ui/JalaliDateInput";
import { FormAlert, amountLabel } from "@/components/forms/formUtils";

export function DebtSettlementForm({
  debt,
  wallets,
  currency,
}: {
  debt: {
    id: string;
    type: "PAYABLE" | "RECEIVABLE";
    title: string;
    remaining: number;
    walletId: string | null;
  };
  wallets: { id: string; name: string }[];
  currency: Currency;
}) {
  const { toast } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayInput());
  const [walletId, setWalletId] = useState(debt.walletId ?? "");
  const [note, setNote] = useState("");

  const isPayable = debt.type === "PAYABLE";

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});

    const payload = {
      debtId: debt.id,
      amount: toStorageAmount(parseAmountInput(amount), currency),
      date,
      walletId: walletId || undefined,
      note,
    };

    startTransition(async () => {
      const result = isPayable
        ? await payDebt(payload)
        : await collectReceivable(payload);
      if (result.ok) {
        toast(isPayable ? "پرداخت بدهی ثبت شد" : "وصول طلب ثبت شد");
        setAmount("");
        setNote("");
        router.refresh();
        return;
      }
      setError(result.error);
      setErrors(result.fieldErrors ?? {});
    });
  }

  return (
    <form onSubmit={submit} noValidate>
      <p className="muted" style={{ fontSize: 12.5, lineHeight: 2, marginBottom: 10 }}>
        باقی‌مانده «{debt.title}»: {formatMoney(debt.remaining, currency)} —{" "}
        {isPayable
          ? "پرداخت، کیف پول را کاهش می‌دهد و در هزینه‌ها حساب نمی‌شود."
          : "وصول، کیف پول را افزایش می‌دهد و در درآمدها حساب نمی‌شود."}
      </p>

      <Field label={amountLabel(currency)} htmlFor="settle-amount" error={errors.amount}>
        <AmountInput id="settle-amount" value={amount} onChange={setAmount} />
      </Field>

      <Field label="تاریخ" htmlFor="settle-date" error={errors.date}>
        <JalaliDateInput id="settle-date" value={date} onChange={setDate} />
      </Field>

      {wallets.length > 0 ? (
        <Field label="کیف پول" htmlFor="settle-wallet" error={errors.walletId}>
          <select
            id="settle-wallet"
            value={walletId}
            onChange={(event) => setWalletId(event.target.value)}
          >
            <option value="">بدون کیف پول مشخص</option>
            {wallets.map((wallet) => (
              <option key={wallet.id} value={wallet.id}>
                {wallet.name}
              </option>
            ))}
          </select>
        </Field>
      ) : null}

      <Field label="یادداشت (اختیاری)" htmlFor="settle-note" error={errors.note}>
        <textarea
          id="settle-note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={2}
        />
      </Field>

      <FormAlert message={error} />
      <button type="submit" className="btn" disabled={pending}>
        {pending ? <span className="spinner" /> : null}
        {isPayable ? "ثبت پرداخت" : "ثبت وصول"}
      </button>
    </form>
  );
}
