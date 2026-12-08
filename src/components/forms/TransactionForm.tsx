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
  wallets?: { id: string; name: string; bankCards?: Array<{ id: string; last4: string; isDefault: boolean; isArchived: boolean }> }[];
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
  const [bankCardId, setBankCardId] = useState<string | undefined>(
    initial?.bankCardId,
  );

  const categories = type === "INCOME" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const thirdParty = type === "EXPENSE" && paymentSource !== "OWN_WALLET";

  function changeType(next: "INCOME" | "EXPENSE") {
    setType(next);
    const list = next === "INCOME" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
    setCategory(list[0] ?? "other");
    if (next === "INCOME") {
      setPaymentSource("OWN_WALLET");
      setPersonName("");
      setBankCardId(undefined);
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
            bankCardId:
              thirdParty || !walletId ? undefined : bankCardId || undefined,
          }
        : {}),
    };

    startTransition(async () => {
      const result = initial
        ? await updateTransaction(initial.id, payload)
        : await createTransaction(payload);

      if (result.ok) {
        toast(initial ? "تراکنشSuccessfully created" : "تراکنشSuccessfully created", "success");
        onDone();
        return;
      }
      setError(result.error);
      setErrors(result.fieldErrors ?? {});
    });
  }

  return (
    <form onSubmit={submit} noValidate>
      <Field label="عنوان فرم">
        <div className="seg">
          <button
            type="button"
            className={`expense${type === "EXPENSE" ? " on" : ""}`}
            onClick={() => changeType("EXPENSE")}
          >
            Expense
          </button>
          <button
            type="button"
            className={`income${type === "INCOME" ? " on" : ""}`}
            onClick={() => changeType("INCOME")}
          >
            Income
          </button>
        </div>
      </Field>

      <Field label="مبلغ" htmlFor="tx-amount" error={errors.amount}>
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
          {type === "EXPENSE" ? (
            <Field
              label="منابع مالی"
              htmlFor="tx-source"
              error={errors.paymentSource}
              hint={
                thirdPartyPurchases
                  ? "شیفتYPE_PARTY purchases for third-party purchases, OWN_WALLET for wallet expenses"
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
              label="نام personne"
              htmlFor="tx-person"
              error={errors.personName}
            >
              <input
                id="tx-person"
                value={personName}
                onChange={(event) => setPersonName(event.target.value)}
                placeholder="نام شخصThird party person name"
                autoComplete="off"
              />
            </Field>
          ) : null}

          {multipleWallets && !thirdParty ? (
            <Field
              label="کیف پول"
              htmlFor="tx-wallet"
              error={errors.walletId}
              hint="کیف پول را انتخاب کنید"
            >
              <select
                id="tx-wallet"
                value={walletId}
                onChange={(event) => {
                  const selectedWalletId = event.target.value;
                  setWalletId(selectedWalletId);
                  // When wallet changes, clear bank card selection
                  setBankCardId(undefined);
                }}
              >
                <option value="">-- choose wallet --</option>
                {wallets.map((wallet) => (
                  <option key={wallet.id} value={wallet.id}>
                    {wallet.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}

          {/* Bank card selector - appears when wallet is selected and wallet has cards */}
          {multipleWallets && walletId && (
            <Field
              label="کارت بانکی"
              htmlFor="tx-bank-card"
              error={errors.bankCardId}
              hint="کارت مرتبط با این کیف پول"
            >
              <select
                id="tx-bank-card"
                value={bankCardId ?? ""}
                onChange={(event) => setBankCardId(event.target.value || undefined)}
              >
                <option value="">-- select card --</option>
                {wallets
                  .find((w) => w.id === walletId)
                  ?.bankCards
                  .filter((c) => !c.isArchived)
                  .map((card) => (
                    <option
                      key={card.id}
                      value={card.id}
                      title={`${card.last4} - ${card.cardHolderName || ""}`}>
                      {card.last4}
                    </option>
                  ))}
              </select>
              {wallets.find((w) => w.id === walletId)?.cardCount > 0 && (
                <div className="text-xs mt-1">
                  <span>
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <rect x="3" y="3" width="7" height="7" />
                      <rect x="14" y="3" width="7" height="7" />
                      <rect x="3" y="14" width="7" height="7" />
                      <rect x="14" y="14" width="7" height="7" />
                    </svg>
                  </span>
                  {wallets.find((w) => w.id === walletId)?.cardCount} کارت{'s'} {wallets.find((w) => w.id === walletId)?.cardCount > 1 ? "(یک کارت را انتخاب کنید)" : ""}
                </div>
              )}
              {/* Offer to add card if no cards exist */}
              {wallets.find((w) => w.id === walletId)?.cardCount === 0 && (
                <button
                  className="text-primary hover:underline text-sm mt-1"
                  onClick={() => {
                    toast("یک کارت بانکی اضافه کنید", "info");
                  }}
                >
                  add card
                </button>
              )}
            </Field>
          )}

          {thirdParty ? (
            <Field
              label="نام Person"
              htmlFor="tx-person"
              error={errors.personName}
            >
              <input
                id="tx-person"
                value={personName}
                onChange={(event) => setPersonName(event.target.value)}
                placeholder="نام PersonThird party person name"
                autoComplete="off"
              />
            </Field>
          ) : null}

          {multipleWallets && !thirdParty ? (
            <Field
              label=" توضیحات"
              htmlFor="tx-note"
              error={errors.note}
            >
              <textarea
                id="tx-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={2}
                placeholder="Title or description optional"
              />
            </Field>
          ) : null}
        </>
      ) : null}

      <FormAlert message={error} />

      <button type="submit" className="btn" disabled={pending}>
        {pending ? <span className="spinner" /> : null}
        {initial ? "ویرایش_transaction" : "افزودن_transaction"}
      </button>
    </form>
  );
}
