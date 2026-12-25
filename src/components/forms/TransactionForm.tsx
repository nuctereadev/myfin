"use client";

import { useMemo, useState, useTransition } from "react";
import { useDataAdapter } from "@/lib/adapter/context";
import {
  CATEGORIES,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
} from "@/lib/constants";
import { todayInput } from "@/lib/format";
import { toDisplayInput, toStorageAmount } from "@/lib/currency";
import type { Currency } from "@/lib/currency";
import { parseAmountInput } from "@/lib/validations";
import { PAYMENT_SOURCE_LABELS } from "@/lib/pro-constants";
import { useToast } from "@/components/providers/ToastProvider";
import { useModal } from "@/components/modals/ModalContext";
import { Field } from "@/components/ui/Field";
import { NamedIcon } from "@/components/ui/Icon";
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
  wallets?: { id: string; name: string; isPrimary?: boolean }[];
  advancedTransactions?: boolean;
  multipleWallets?: boolean;
  thirdPartyPurchases?: boolean;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const { categories: categoryOptions } = useModal();
  const adapter = useDataAdapter();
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
  const defaultWalletId =
    (wallets.find((wallet) => wallet.isPrimary) ?? wallets[0])?.id ?? "";
  const keepUnassigned = Boolean(initial && !initial.walletId);
  const [walletId, setWalletId] = useState(
    initial ? (initial.walletId ?? "") : (presetWalletId ?? defaultWalletId),
  );
  const [personName, setPersonName] = useState(initial?.personName ?? "");
  const [isRefund, setIsRefund] = useState(initial?.kind === "REFUND");
  const [catOpen, setCatOpen] = useState(false);

  const categoryList = useMemo(() => {
    const builtins = (type === "INCOME" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map(
      (key) => ({
        key,
        label: CATEGORIES[key].label,
        icon: CATEGORIES[key].icon,
        color: CATEGORIES[key].color,
      }),
    );
    const custom = categoryOptions
      .filter((item) => item.custom && item.type === type)
      .map((item) => ({
        key: item.key,
        label: item.label,
        icon: item.icon,
        color: item.color,
      }));
    const list = [...builtins, ...custom];
    // Keep an existing value selectable even if it is an old or removed category.
    if (category && !list.some((item) => item.key === category)) {
      const fallback = categoryOptions.find((item) => item.key === category);
      list.push({
        key: category,
        label: fallback?.label ?? CATEGORIES.other.label,
        icon: fallback?.icon ?? CATEGORIES.other.icon,
        color: fallback?.color ?? CATEGORIES.other.color,
      });
    }
    return list;
  }, [type, categoryOptions, category]);

  const selected = categoryList.find((item) => item.key === category) ?? categoryList[0];
  const selectedOption = categoryOptions.find((item) => item.key === category);
  const categoryHint = selectedOption?.excludeFromReports
    ? type === "INCOME"
      ? "این دسته فقط ورود پول را ثبت می‌کند؛ در جمع درآمد و گزارش‌ها حساب نمی‌شود."
      : "این دسته از موجودی کیف پول کم می‌کند، ولی در جمع هزینه، بودجه‌ها و گزارش‌ها حساب نمی‌شود."
    : undefined;
  const thirdParty = type === "EXPENSE" && paymentSource !== "OWN_WALLET";

  function changeType(next: "INCOME" | "EXPENSE") {
    setType(next);
    setCatOpen(false);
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
      const callOptions = {
        entitlements: {
          advancedTransactionTypes: advancedTransactions,
          multipleWallets,
          thirdPartyPurchases,
        },
      };
      const result = initial
        ? await adapter.transactions.update(initial.id, payload, callOptions)
        : await adapter.transactions.create(payload, callOptions);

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

      <div className={`fld${errors.category ? " bad" : ""}`}>
        <span>دسته‌بندی</span>
        <div className="catpick">
          <button
            type="button"
            className="catpick-btn"
            aria-haspopup="listbox"
            aria-expanded={catOpen}
            onClick={() => setCatOpen((open) => !open)}
          >
            <span
              className="cat-ic"
              style={{ ["--c" as string]: selected?.color }}
            >
              <NamedIcon name={selected?.icon ?? "MoreHorizontal"} />
            </span>
            <span className="cat-lb">{selected?.label}</span>
            <span className="catpick-chev">
              <NamedIcon name="ChevronDown" />
            </span>
          </button>
          {catOpen ? (
            <div
              className="catpick-panel"
              role="listbox"
              aria-label="انتخاب دسته‌بندی"
            >
              {categoryList.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="option"
                  aria-selected={category === item.key}
                  className={`catpick-item${category === item.key ? " on" : ""}`}
                  style={{ ["--c" as string]: item.color }}
                  onClick={() => {
                    setCategory(item.key);
                    setCatOpen(false);
                  }}
                >
                  <span className="cat-ic">
                    <NamedIcon name={item.icon} />
                  </span>
                  <span className="cat-lb">{item.label}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
        {categoryHint ? (
          <i className="hint" style={{ fontStyle: "normal" }}>
            {categoryHint}
          </i>
        ) : null}
        <em>{errors.category ?? ""}</em>
      </div>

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
              hint={
                keepUnassigned
                  ? "این تراکنش قدیمی به کیف پول مشخصی متصل نیست؛ می‌توانی همان‌طور بگذاری یا کیف پول انتخاب کنی."
                  : wallets.length === 0
                    ? "هنوز کیف پولی نساخته‌ای؛ تراکنش بدون کیف پول ثبت می‌شود."
                    : "به‌طور پیش‌فرض در کیف پول اصلی ثبت می‌شود."
              }
            >
              <select
                id="tx-wallet"
                value={walletId}
                onChange={(event) => setWalletId(event.target.value)}
              >
                {keepUnassigned || wallets.length === 0 ? (
                  <option value="">بدون کیف پول مشخص</option>
                ) : null}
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
