"use client";

import { useState, useTransition } from "react";
import { createTransaction, updateTransaction } from "@/lib/actions";
import {
  CATEGORIES,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  type CategoryKey,
} from "@/lib/constants";
import { todayInput } from "@/lib/format";
import { toDisplayInput, toStorageAmount } from "@/lib/currency";
import type { Currency } from "@/lib/currency";
import { parseAmountInput } from "@/lib/validations";
import { PAYMENT_SOURCE_LABELS } from "@/lib/pro-constants";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { AmountInput } from "@/components/ui/AmountInput";
import { JalaliDateInput } from "@/components/ui/JalaliDateInput";
import { FormAlert, amountLabel } from "./formUtils";
import type { TransactionFormData } from "@/components/modals/types";

export function TransactionForm({
  initial,
  presetWalletId,
  currency,
  wallets = [],
  advancedTransactions = false,
  multipleWallets = false,
  thirdPartyPurchases = false,
  onDone,
}: {
  initial?: TransactionFormData;
  /** Pre-selects a wallet when the form is opened from a wallet card. */
  presetWalletId?: string;
  currency: Currency;
  wallets?: { id: string; name: string }[];
  advancedTransactions?: boolean;
  multipleWallets?: boolean;
  thirdPartyPurchases?: boolean;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [type, setType] = useState<"INCOME" | "EXPENSE">(initial?.type ?? "EXPENSE");
  const [category, setCategory] = useState<string>(
    initial?.category ?? EXPENSE_CATEGORIES[0] ?? "other",
  );
  const [title, setTitle] = useState(initial?.title ?? "");
  const [amount, setAmount] = useState(
    initial ? toDisplayInput(initial.amount, currency) : "",
  );
  const [date, setDate] = useState(initial?.date ?? todayInput());
  const [note, setNote] = useState(initial?.note ?? "");
  const [paymentSource, setPaymentSource] = useState(
    initial?.paymentSource ?? "OWN_WALLET",
  );
  const [walletId, setWalletId] = useState(initial?.walletId ?? presetWalletId ?? "");
  const [personName, setPersonName] = useState(initial?.personName ?? "");
  const [isRefund, setIsRefund] = useState(initial?.kind === "REFUND");

  const categories = type === "INCOME" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const thirdParty = type === "EXPENSE" && paymentSource !== "OWN_WALLET";

  function changeType(next: "INCOME" | "EXPENSE") {
    setType(next);
    const list = next === "INCOME" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
    setCategory(list[0] ?? "other");
    if (next === "INCOME") {
      setPaymentSource("OWN_WALLET");
      setPersonName("");
    }
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});

    const parsedAmount = parseAmountInput(amount);
    const payload = {
      title,
      amount: toStorageAmount(parsedAmount, currency),
      type,
      category,
      date,
      note,
      ...(advancedTransactions
        ? {
            kind: isRefund ? "REFUND" : undefined,
            paymentSource,
            walletId: thirdParty ? undefined : walletId || undefined,
            personName: thirdParty ? personName : undefined,
          }
        : {}),
    };

    startTransition(async () => {
      const result = initial
        ? await updateTransaction(initial.id, payload)
        : await createTransaction(payload);

      if (result.ok) {
        toast(initial ? "تراکنش ویرایش شد" : "تراکنش ثبت شد");
        onDone();
        return;
      }
      setError(result.error);
      setErrors(result.fieldErrors ?? {});
    });
  }

  return (
    <form onSubmit={submit} noValidate>
      <Field label="نوع تراکنش">
        <div className="seg">
          <button
            type="button"
            className={`expense${type === "EXPENSE" ? " on" : ""}`}
            onClick={() => changeType("EXPENSE")}
          >
            هزینه
          </button>
          <button
            type="button"
            className={`income${type === "INCOME" ? " on" : ""}`}
            onClick={() => changeType("INCOME")}
          >
            درآمد
          </button>
        </div>
      </Field>

      <Field label="عنوان" htmlFor="tx-title" error={errors.title}>
        <input
          id="tx-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="مثلاً خرید هفتگی"
          autoComplete="off"
        />
      </Field>

      <Field label={amountLabel(currency)} htmlFor="tx-amount" error={errors.amount}>
        <AmountInput id="tx-amount" value={amount} onChange={setAmount} />
      </Field>

      <Field label="دسته‌بندی" htmlFor="tx-category" error={errors.category}>
        <select
          id="tx-category"
          value={category}
          onChange={(event) => setCategory(event.target.value)}
        >
          {categories.map((key) => (
            <option key={key} value={key}>
              {CATEGORIES[key as CategoryKey].label}
            </option>
          ))}
        </select>
      </Field>

      <Field label="تاریخ" htmlFor="tx-date" error={errors.date}>
        <JalaliDateInput id="tx-date" value={date} onChange={setDate} />
      </Field>

      {advancedTransactions ? (
        <>
          <div className="row" style={{ padding: "4px 0" }}>
            <span>بازگشت وجه (Refund)</span>
            <span className="sw">
              <input
                type="checkbox"
                checked={isRefund}
                onChange={(event) => setIsRefund(event.target.checked)}
                aria-label="بازگشت وجه"
              />
              <i />
            </span>
          </div>

          {type === "EXPENSE" ? (
            <Field
              label="منبع پرداخت"
              htmlFor="tx-source"
              error={errors.paymentSource}
              hint={
                thirdPartyPurchases
                  ? "اگر شخص دیگری هزینه را پرداخت کرده، مبلغ از کیف پول شما کم نمی‌شود و یک بدهی ثبت می‌گردد."
                  : undefined
              }
            >
              <select
                id="tx-source"
                value={paymentSource}
                onChange={(event) => setPaymentSource(event.target.value)}
              >
                {Object.entries(PAYMENT_SOURCE_LABELS)
                  .filter(([key]) =>
                    key === "OWN_WALLET" ? true : thirdPartyPurchases,
                  )
                  .map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
              </select>
            </Field>
          ) : null}

          {thirdParty ? (
            <Field
              label="پرداخت‌کننده"
              htmlFor="tx-person"
              error={errors.personName}
            >
              <input
                id="tx-person"
                value={personName}
                onChange={(event) => setPersonName(event.target.value)}
                placeholder="نام شخص یا سازمان"
                autoComplete="off"
              />
            </Field>
          ) : null}

          {multipleWallets && !thirdParty ? (
            <Field
              label="کیف پول"
              htmlFor="tx-wallet"
              error={errors.walletId}
              hint="در صورت خالی گذاشتن، تراکنش به کیف پول مشخصی متصل نمی‌شود."
            >
              <select
                id="tx-wallet"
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
        </>
      ) : null}

      <Field label="یادداشت (اختیاری)" htmlFor="tx-note" error={errors.note}>
        <textarea
          id="tx-note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={2}
        />
      </Field>

      <FormAlert message={error} />

      <button type="submit" className="btn" disabled={pending}>
        {pending ? <span className="spinner" /> : null}
        {initial ? "ذخیره تغییرات" : "ثبت تراکنش"}
      </button>
    </form>
  );
}
