"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useDataAdapter } from "@/lib/adapter/context";
import { DEBT_TYPE_LABELS } from "@/lib/pro-constants";
import { todayInput } from "@/lib/format";
import { toStorageAmount, toDisplayInput, type Currency } from "@/lib/currency";
import { parseAmountInput } from "@/lib/validations";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { AmountInput } from "@/components/ui/AmountInput";
import { JalaliDateInput } from "@/components/ui/JalaliDateInput";
import { FormAlert, amountLabel } from "@/components/forms/formUtils";

export interface DebtFormInitial {
  id: string;
  type: "PAYABLE" | "RECEIVABLE";
  title: string;
  amount: number;
  personName: string;
  personType: string;
  createdDate: string;
  dueDate: string | null;
  description: string | null;
  walletId: string | null;
  attachmentName?: string | null;
  attachmentUrl?: string | null;
}

export function DebtForm({
  currency,
  wallets,
  initial,
  allowPayable = true,
  allowReceivable = true,
  allowAttachment = false,
  onDone,
}: {
  currency: Currency;
  wallets: { id: string; name: string }[];
  initial?: DebtFormInitial;
  allowPayable?: boolean;
  allowReceivable?: boolean;
  allowAttachment?: boolean;
  onDone?: () => void;
}) {
  const { toast } = useToast();
  const router = useRouter();
  const adapter = useDataAdapter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [type, setType] = useState<"PAYABLE" | "RECEIVABLE">(
    initial?.type ?? (allowPayable ? "PAYABLE" : "RECEIVABLE"),
  );
  const [title, setTitle] = useState(initial?.title ?? "");
  const [amount, setAmount] = useState(
    initial ? toDisplayInput(initial.amount, currency) : "",
  );
  const [personName, setPersonName] = useState(initial?.personName ?? "");
  const [personType, setPersonType] = useState<"PERSON" | "ORGANIZATION">(
    initial?.personType === "ORGANIZATION" ? "ORGANIZATION" : "PERSON",
  );
  const [createdDate, setCreatedDate] = useState(
    initial?.createdDate?.slice(0, 10) ?? todayInput(),
  );
  const [dueDate, setDueDate] = useState(initial?.dueDate?.slice(0, 10) ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [walletId, setWalletId] = useState(initial?.walletId ?? "");
  const [cashMovement, setCashMovement] = useState<"NONE" | "RECEIVE" | "PAY">(
    "NONE",
  );
  const [attachmentName, setAttachmentName] = useState(
    initial?.attachmentName ?? "",
  );
  const [attachmentUrl, setAttachmentUrl] = useState(initial?.attachmentUrl ?? "");

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});

    const payload = {
      type,
      title,
      amount: toStorageAmount(parseAmountInput(amount), currency),
      personName,
      personType,
      createdDate,
      dueDate: dueDate || undefined,
      description,
      walletId: walletId || undefined,
      cashMovement: initial ? undefined : cashMovement,
      attachmentName: allowAttachment ? attachmentName || undefined : undefined,
      attachmentUrl: allowAttachment ? attachmentUrl || undefined : undefined,
    };

    startTransition(async () => {
      const result = initial
        ? await adapter.debts.updateDebt(initial.id, payload)
        : await adapter.debts.createDebt(payload);
      if (result.ok) {
        toast(initial ? "بدهی/طلب بهروزرسانی شد" : "بدهی/طلب ثبت شد");
        if (!initial && adapter.mode === "web") {
          router.push("/debts");
        }
        adapter.refresh();
        onDone?.();
        return;
      }
      setError(result.error);
      setErrors(result.fieldErrors ?? {});
    });
  }

  return (
    <form onSubmit={submit} noValidate>
      <Field label="نوع" htmlFor="debt-type" error={errors.type}>
        <select
          id="debt-type"
          value={type}
          disabled={Boolean(initial)}
          onChange={(event) =>
            setType(event.target.value as "PAYABLE" | "RECEIVABLE")
          }
        >
          <option value="PAYABLE" disabled={!allowPayable}>
            {DEBT_TYPE_LABELS.PAYABLE}
          </option>
          <option value="RECEIVABLE" disabled={!allowReceivable}>
            {DEBT_TYPE_LABELS.RECEIVABLE}
          </option>
        </select>
      </Field>

      <Field label="عنوان" htmlFor="debt-title" error={errors.title}>
        <input
          id="debt-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="مثلاً وام مسکن"
          autoComplete="off"
        />
      </Field>

      <Field label={amountLabel(currency)} htmlFor="debt-amount" error={errors.amount}>
        <AmountInput id="debt-amount" value={amount} onChange={setAmount} />
      </Field>

      <Field
        label={type === "PAYABLE" ? "طلبکار / سازمان" : "بدهکار / سازمان"}
        htmlFor="debt-person"
        error={errors.personName}
      >
        <input
          id="debt-person"
          value={personName}
          onChange={(event) => setPersonName(event.target.value)}
          placeholder="نام شخص یا سازمان"
          autoComplete="off"
        />
      </Field>

      <Field label="نوع طرف" htmlFor="debt-person-type">
        <select
          id="debt-person-type"
          value={personType}
          onChange={(event) =>
            setPersonType(event.target.value as "PERSON" | "ORGANIZATION")
          }
        >
          <option value="PERSON">شخص حقیقی</option>
          <option value="ORGANIZATION">سازمان / شخص حقوقی</option>
        </select>
      </Field>

      <Field label="تاریخ ثبت" htmlFor="debt-created" error={errors.createdDate}>
        <JalaliDateInput
          id="debt-created"
          value={createdDate}
          onChange={setCreatedDate}
        />
      </Field>

      <Field label="سررسید (اختیاری)" htmlFor="debt-due" error={errors.dueDate}>
        <JalaliDateInput
          id="debt-due"
          value={dueDate}
          onChange={setDueDate}
          allowClear
          placeholder="بدون سررسید"
        />
      </Field>

      {wallets.length > 0 ? (
        <Field
          label="کیف پول مرتبط (اختیاری)"
          htmlFor="debt-wallet"
          error={errors.walletId}
          hint="برای تسویه و وصول، این کیف پول به‌صورت پیش‌فرض پیشنهاد می‌شود."
        >
          <select
            id="debt-wallet"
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

      {!initial ? (
        <Field
          label="جریان نقدی هنگام ثبت"
          htmlFor="debt-cash"
          error={errors.cashMovement}
          hint={
            type === "PAYABLE"
              ? "دریافت وام موجودی کیف پول را افزایش می‌دهد، بدون اینکه درآمد محسوب شود."
              : "پرداخت وام به دیگری موجودی کیف پول را کاهش می‌دهد، بدون اینکه هزینه محسوب شود."
          }
        >
          <select
            id="debt-cash"
            value={cashMovement}
            onChange={(event) =>
              setCashMovement(event.target.value as "NONE" | "RECEIVE" | "PAY")
            }
          >
            <option value="NONE">فقط ثبت بدهی/طلب</option>
            <option value={type === "PAYABLE" ? "RECEIVE" : "PAY"}>
              {type === "PAYABLE" ? "مبلغ را دریافت می‌کنم" : "مبلغ را پرداخت می‌کنم"}
            </option>
          </select>
        </Field>
      ) : null}

      <Field
        label="توضیحات (اختیاری)"
        htmlFor="debt-description"
        error={errors.description}
      >
        <textarea
          id="debt-description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          rows={2}
        />
      </Field>

      {allowAttachment ? (
        <>
          <Field
            label="نام پیوست (اختیاری)"
            htmlFor="debt-attachment-name"
            error={errors.attachmentName}
          >
            <input
              id="debt-attachment-name"
              value={attachmentName}
              onChange={(event) => setAttachmentName(event.target.value)}
              placeholder="مثلاً قرارداد وام"
              autoComplete="off"
            />
          </Field>
          <Field
            label="آدرس فایل پیوست (اختیاری)"
            htmlFor="debt-attachment-url"
            error={errors.attachmentUrl}
            hint="لینک فایل سند (مثلاً گوگل‌درایو یا فضای ابری)."
          >
            <input
              id="debt-attachment-url"
              dir="ltr"
              value={attachmentUrl}
              onChange={(event) => setAttachmentUrl(event.target.value)}
              placeholder="https://…"
              autoComplete="off"
            />
          </Field>
        </>
      ) : null}

      <FormAlert message={error} />
      <button type="submit" className="btn" disabled={pending}>
        {pending ? <span className="spinner" /> : null}
        {initial ? "ذخیره تغییرات" : "ثبت بدهی/طلب"}
      </button>
    </form>
  );
}
