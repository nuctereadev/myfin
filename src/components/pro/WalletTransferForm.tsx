"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createWalletTransfer } from "@/lib/pro-actions";
import { todayInput } from "@/lib/format";
import { toStorageAmount, type Currency } from "@/lib/currency";
import { parseAmountInput } from "@/lib/validations";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { AmountInput } from "@/components/ui/AmountInput";
import { JalaliDateInput } from "@/components/ui/JalaliDateInput";
import { FormAlert, amountLabel } from "@/components/forms/formUtils";

export function WalletTransferForm({
  wallets,
  defaultFrom,
  currency,
}: {
  wallets: { id: string; name: string }[];
  defaultFrom?: string;
  currency: Currency;
}) {
  const { toast } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [fromWalletId, setFrom] = useState(defaultFrom ?? wallets[0]?.id ?? "");
  const [toWalletId, setTo] = useState(
    wallets.find((wallet) => wallet.id !== (defaultFrom ?? wallets[0]?.id))?.id ?? "",
  );
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayInput());
  const [note, setNote] = useState("");
  const [reference, setReference] = useState("");

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});

    startTransition(async () => {
      const result = await createWalletTransfer({
        fromWalletId,
        toWalletId,
        amount: toStorageAmount(parseAmountInput(amount), currency),
        date,
        note,
        reference,
      });
      if (result.ok) {
        toast("انتقال بین کیف پول‌ها ثبت شد");
        setAmount("");
        setNote("");
        setReference("");
        router.refresh();
        return;
      }
      setError(result.error);
      setErrors(result.fieldErrors ?? {});
    });
  }

  if (wallets.length < 2) {
    return (
      <div className="alert">
        <span>برای انتقال، حداقل دو کیف پول فعال لازم است.</span>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate>
      <Field label="از کیف پول" htmlFor="transfer-from" error={errors.fromWalletId}>
        <select
          id="transfer-from"
          value={fromWalletId}
          onChange={(event) => setFrom(event.target.value)}
        >
          {wallets.map((wallet) => (
            <option key={wallet.id} value={wallet.id}>
              {wallet.name}
            </option>
          ))}
        </select>
      </Field>

      <Field label="به کیف پول" htmlFor="transfer-to" error={errors.toWalletId}>
        <select
          id="transfer-to"
          value={toWalletId}
          onChange={(event) => setTo(event.target.value)}
        >
          {wallets.map((wallet) => (
            <option key={wallet.id} value={wallet.id}>
              {wallet.name}
            </option>
          ))}
        </select>
      </Field>

      <Field label={amountLabel(currency)} htmlFor="transfer-amount" error={errors.amount}>
        <AmountInput id="transfer-amount" value={amount} onChange={setAmount} />
      </Field>

      <Field label="تاریخ" htmlFor="transfer-date" error={errors.date}>
        <JalaliDateInput id="transfer-date" value={date} onChange={setDate} />
      </Field>

      <Field label="مرجع (اختیاری)" htmlFor="transfer-ref" error={errors.reference}>
        <input
          id="transfer-ref"
          value={reference}
          onChange={(event) => setReference(event.target.value)}
          placeholder="شماره پیگیری یا مرجع بانکی"
        />
      </Field>

      <Field label="یادداشت (اختیاری)" htmlFor="transfer-note" error={errors.note}>
        <textarea
          id="transfer-note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={2}
        />
      </Field>

      <p className="muted" style={{ fontSize: 12, lineHeight: 2 }}>
        انتقال بین کیف پول‌ها، درآمد یا هزینه محسوب نمی‌شود و جمع دارایی‌ها تغییری
        نمی‌کند.
      </p>

      <FormAlert message={error} />
      <button type="submit" className="btn" disabled={pending}>
        {pending ? <span className="spinner" /> : null}
        ثبت انتقال
      </button>
    </form>
  );
}
