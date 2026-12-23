"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight } from "lucide-react";
import { createWalletTransfer } from "@/lib/pro-actions";
import { todayInput } from "@/lib/format";
import { currencyLabel, formatMoney, toStorageAmount, type Currency } from "@/lib/currency";
import { parseAmountInput } from "@/lib/validations";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { AmountInput } from "@/components/ui/AmountInput";
import { JalaliDateInput } from "@/components/ui/JalaliDateInput";
import { FormAlert, amountLabel } from "@/components/forms/formUtils";

export interface TransferWalletOption {
  id: string;
  name: string;
  balance?: number;
}

export function WalletTransferForm({
  wallets,
  defaultFrom,
  currency,
  onDone,
}: {
  wallets: TransferWalletOption[];
  defaultFrom?: string;
  currency: Currency;
  onDone?: () => void;
}) {
  const { toast } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const initialFrom =
    (defaultFrom && wallets.some((wallet) => wallet.id === defaultFrom)
      ? defaultFrom
      : wallets[0]?.id) ?? "";
  const initialTo = wallets.find((wallet) => wallet.id !== initialFrom)?.id ?? "";
  const [fromWalletId, setFrom] = useState(initialFrom);
  const [toWalletId, setTo] = useState(initialTo);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayInput());
  const [note, setNote] = useState("");
  const [reference, setReference] = useState("");

  const fromWallet = wallets.find((wallet) => wallet.id === fromWalletId);
  const unit = currencyLabel(currency);

  function pickFrom(id: string) {
    setFrom(id);
    if (id === toWalletId) {
      setTo(wallets.find((wallet) => wallet.id !== id)?.id ?? "");
    }
  }

  function pickTo(id: string) {
    setTo(id);
    if (id === fromWalletId) {
      setFrom(wallets.find((wallet) => wallet.id !== id)?.id ?? "");
    }
  }

  function swap() {
    setFrom(toWalletId);
    setTo(fromWalletId);
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});

    if (!fromWalletId || !toWalletId || fromWalletId === toWalletId) {
      setError("کیف پول مبدأ و مقصد باید متفاوت باشند");
      return;
    }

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
        toast("انتقال با موفقیت ثبت شد");
        setAmount("");
        setNote("");
        setReference("");
        router.refresh();
        onDone?.();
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
    <form className="wform" onSubmit={submit} noValidate>
      <div className="transfer-pick">
        <Field label="از حساب / کیف پول" htmlFor="transfer-from" error={errors.fromWalletId}>
          <select
            id="transfer-from"
            value={fromWalletId}
            onChange={(event) => pickFrom(event.target.value)}
          >
            {wallets.map((wallet) => (
              <option key={wallet.id} value={wallet.id} disabled={wallet.id === toWalletId}>
                {wallet.name}
              </option>
            ))}
          </select>
        </Field>

        <button
          type="button"
          className="transfer-swap"
          onClick={swap}
          title="جابه‌جایی مبدأ و مقصد"
          aria-label="جابه‌جایی مبدأ و مقصد"
        >
          <ArrowLeftRight />
        </button>

        <Field label="به حساب / کیف پول" htmlFor="transfer-to" error={errors.toWalletId}>
          <select
            id="transfer-to"
            value={toWalletId}
            onChange={(event) => pickTo(event.target.value)}
          >
            {wallets.map((wallet) => (
              <option key={wallet.id} value={wallet.id} disabled={wallet.id === fromWalletId}>
                {wallet.name}
              </option>
            ))}
          </select>
        </Field>
      </div>

      {fromWallet?.balance !== undefined ? (
        <p className="transfer-balance">
          موجودی فعلی مبدأ: <b>{formatMoney(fromWallet.balance, currency)}</b> {unit}
        </p>
      ) : null}

      <div className="wform-row">
        <Field label={amountLabel(currency)} htmlFor="transfer-amount" error={errors.amount}>
          <AmountInput id="transfer-amount" value={amount} onChange={setAmount} />
        </Field>
        <Field label="تاریخ" htmlFor="transfer-date" error={errors.date}>
          <JalaliDateInput id="transfer-date" value={date} onChange={setDate} />
        </Field>
      </div>

      <div className="wform-row">
        <Field label="مرجع (اختیاری)" htmlFor="transfer-ref" error={errors.reference}>
          <input
            id="transfer-ref"
            value={reference}
            onChange={(event) => setReference(event.target.value)}
            placeholder="شماره پیگیری یا مرجع بانکی"
          />
        </Field>
        <Field label="یادداشت (اختیاری)" htmlFor="transfer-note" error={errors.note}>
          <input
            id="transfer-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="مثلاً انتقال به حساب پس‌انداز"
          />
        </Field>
      </div>

      <p className="transfer-hint">
        انتقال بین حساب‌های خودتان درآمد یا هزینه نیست؛ فقط موجودی دو حساب جابه‌جا
        می‌شود.
      </p>

      <FormAlert message={error} />
      <button type="submit" className="btn" disabled={pending}>
        {pending ? <span className="spinner" /> : null}
        ثبت انتقال
      </button>
    </form>
  );
}
