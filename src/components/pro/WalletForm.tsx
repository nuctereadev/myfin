"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createWallet, updateWallet } from "@/lib/pro-actions";
import {
  WALLET_TYPES,
  WALLET_TYPE_KEYS,
  WALLET_ICON_OPTIONS,
  WALLET_COLOR_OPTIONS,
  walletDisplayMeta,
} from "@/lib/pro-constants";
import { toStorageAmount, toDisplayInput, type Currency } from "@/lib/currency";
import { parseAmountInput } from "@/lib/validations";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { AmountInput } from "@/components/ui/AmountInput";
import { FormAlert, amountLabel } from "@/components/forms/formUtils";

export interface WalletFormInitial {
  id: string;
  name: string;
  type: string;
  customType: string | null;
  icon: string | null;
  color: string | null;
  currency: string;
  initialBalance: number;
  description: string | null;
  accountNumber: string | null;
  groupId: string | null;
  isPrimary: boolean;
  isHidden: boolean;
  allowNegative: boolean;
  creditLimit: number | null;
  sortOrder: number;
  archivedAt?: string | null;
}

export interface WalletFormProps {
  initial?: WalletFormInitial;
  currency: Currency;
  groups?: { id: string; name: string }[];
  onDone?: () => void;
}

export function WalletForm({
  initial,
  currency,
  groups = [],
  onDone,
}: WalletFormProps) {
  const { toast } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [name, setName] = useState(initial?.name ?? "");
  const [type, setType] = useState(initial?.type ?? "CASH");
  const [customType, setCustomType] = useState(initial?.customType ?? "");
  const [icon, setIcon] = useState(initial?.icon ?? null);
  const [color, setColor] = useState(initial?.color ?? null);
  const [walletCurrency, setWalletCurrency] = useState<"TOMAN" | "RIAL">(
    initial?.currency === "RIAL" ? "RIAL" : "TOMAN",
  );
  const [initialBalance, setInitialBalance] = useState(
    initial ? toDisplayInput(initial.initialBalance, currency) : "",
  );
  const [description, setDescription] = useState(initial?.description ?? "");
  const [accountNumber, setAccountNumber] = useState(initial?.accountNumber ?? "");
  const [groupId, setGroupId] = useState(initial?.groupId ?? "");
  const [isPrimary, setIsPrimary] = useState(Boolean(initial?.isPrimary));
  const [isHidden, setIsHidden] = useState(Boolean(initial?.isHidden));
  const [allowNegative, setAllowNegative] = useState(
    Boolean(initial?.allowNegative),
  );
  const [creditLimit, setCreditLimit] = useState(
    initial?.creditLimit ? toDisplayInput(initial.creditLimit, currency) : "",
  );
  const [sortOrder, setSortOrder] = useState(
    initial?.sortOrder ?? 0,
  );

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});

    const payload: Record<string, unknown> = {
      name,
      type,
      currency: walletCurrency,
      initialBalance: toStorageAmount(parseAmountInput(initialBalance), currency),
      description,
      accountNumber,
      groupId: groupId || undefined,
      isPrimary,
      isHidden,
      allowNegative,
      creditLimit:
        walletCurrency === "TOMAN" && creditLimit
          ? toStorageAmount(parseAmountInput(creditLimit), currency)
          : undefined,
      sortOrder: Number(sortOrder) || 0,
    };
    if (type === "CUSTOM") {
      payload.customType = customType || "سفارشی";
    }

    startTransition(async () => {
      const result = initial
        ? await updateWallet(initial.id, payload)
        : await createWallet(payload);
      if (result.ok) {
        toast(initial ? "کیف پول به‌روزرسانی شد" : "کیف پول ساخته شد", "success");
        onDone?.();
        if (!onDone) router.refresh();
        return;
      }
      setError(result.error);
      setErrors(result.fieldErrors ?? {});
    });
  }

  const meta = walletDisplayMeta(type, customType || undefined, icon, color);

  return (
    <form onSubmit={submit} noValidate>
      <Field label="نام کیف پول" htmlFor="wallet-name" error={errors.name}>
        <input
          id="wallet-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="مثلاً حساب بانکی اصلی"
          autoComplete="off"
        />
      </Field>

      <Field label="نوع کیف پول" htmlFor="wallet-type" error={errors.type}>
        <select
          id="wallet-type"
          value={type}
          onChange={(event) => setType(event.target.value)}
        >
          {WALLET_TYPE_KEYS.map((key) => (
            <option key={key} value={key}>
              {WALLET_TYPES[key].label}
            </option>
          ))}
        </select>
      </Field>

      {type === "CUSTOM" && (
        <Field label="نام نوع سفارشی" htmlFor="wallet-custom" error={errors.customType}>
          <input
            id="wallet-custom"
            value={customType}
            onChange={(event) => setCustomType(event.target.value)}
            placeholder="مثلاً کیف پولی เดท..."
          />
        </Field>
      )}

      <Field label="آیکون" htmlFor="wallet-icon" error={errors.icon}>
        <select
          id="wallet-icon"
          value={icon ?? ""}
          onChange={(event) => setIcon(event.target.value || null)}
        >
          <option value="">{walletDisplayMeta(type).icon}</option>
          {WALLET_ICON_OPTIONS.map((key) => (
            <option key={key} value={key}>
              {key}
            </option>
          ))}
        </select>
      </Field>

      <Field label="رنگ" htmlFor="wallet-color" error={errors.color}>
        <select
          id="wallet-color"
          value={color ?? ""}
          onChange={(event) => setColor(event.target.value || null)}
        >
          <option value="">{walletDisplayMeta(type).color}</option>
          {WALLET_COLOR_OPTIONS.map((key) => (
            <option key={key} value={key}>
              {key}
            </option>
          ))}
        </select>
      </Field>

      <Field label="واحد نمایش" htmlFor="wallet-currency" error={errors.currency}>
        <select
          id="wallet-currency"
          value={walletCurrency}
          onChange={(event) =>
            setWalletCurrency(event.target.value as "TOMAN" | "RIAL")
          }
        >
          <option value="TOMAN">تومان</option>
          <option value="RIAL">ریال</option>
        </select>
      </Field>

      <Field
        label={amountLabel(currency)}
        htmlFor="wallet-initial"
        error={errors.initialBalance}
        hint={
          initial
            ? "موجودی افتتاحیه پس از ثبت قابل تغییر نیست تا سابقه مالی دستکاری نشود."
            : "موجودی شروع کیف پول؛ می‌تواند صفر باشد."
        }
      >
        <AmountInput
          id="wallet-initial"
          value={initialBalance}
          onChange={setInitialBalance}
          disabled={Boolean(initial)}
        />
      </Field>

      {type === "CREDIT_CARD" && (
        <Field
          label="سقف اعتبار (تومان)"
          htmlFor="wallet-limit"
          error={errors.creditLimit}
          hint="سقف اعتبار کارت اعتباری؛ این مقدار به موجودی نقدی اضافه نمی‌شود."
        >
          <AmountInput id="wallet-limit" value={creditLimit} onChange={setCreditLimit} />
        </Field>
      )}

      <Field
        label="شماره حساب/مرجع (اختیاری)"
        htmlFor="wallet-account"
        error={errors.accountNumber}
      >
        <input
          id="wallet-account"
          value={accountNumber}
          onChange={(event) => setAccountNumber(event.target.value)}
          placeholder="شماره حساب یا کد مرجع"
        />
      </Field>

      {groups.length > 0 && (
        <Field label="گروه" htmlFor="wallet-group" error={errors.groupId}>
          <select id="wallet-group" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            <option value="">بدون گروه</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </Field>
      )}

      <Field label="توضیحات (اختیاری)" htmlFor="wallet-description" error={errors.description}>
        <textarea
          id="wallet-description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          rows={2}
        />
      </Field>

      <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 8 }}>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={isPrimary}
            onChange={(e) => setIsPrimary(e.target.checked)}
          />
         primary? 
          <span>کیف پول اصلی</span>
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={isHidden}
            onChange={(e) => setIsHidden(e.target.checked)}
          />
          <span>مخفی از داشبورد</span>
        </label>
        {type !== "CREDIT_CARD" && (
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={allowNegative}
              onChange={(e) => setAllowNegative(e.target.checked)}
            />
            <span>اجازه موجودی منفی</span>
          </label>
        )}
      </div>

      <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 8 }}>
        <label style={{ fontSize: 12.5 }}>ترتیب نمایش:</label>
        <input
          type="number"
          value={sortOrder}
          onChange={(e) => setSortOrder(Number(e.target.value) || 0)}
          style={{ width: 80 }}
        />
      </div>

      <FormAlert message={error} />
      <button type="submit" className="btn" disabled={pending}>
        {pending ? <span className="spinner" /> : null}
        {initial ? "ذخیره تغییرات" : "ساخت کیف پول"}
      </button>
    </form>
  );
}
