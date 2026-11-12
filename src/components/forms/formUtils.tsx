"use client";

import { AlertTriangle } from "lucide-react";
import { formatJalali, parseDateInput } from "@/lib/format";
import type { Currency } from "@/lib/currency";
import { currencyLabel } from "@/lib/currency";
import type { ActionResult } from "@/lib/validations";

export function DateHint({ value }: { value: string }) {
  const parsed = parseDateInput(value);
  if (!parsed) return null;
  return (
    <i className="hint" style={{ fontStyle: "normal" }}>
      تاریخ شمسی: {formatJalali(parsed)}
    </i>
  );
}

export function FormAlert({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="alert" role="alert">
      <AlertTriangle />
      <span>{message}</span>
    </div>
  );
}

export function amountLabel(currency: Currency): string {
  return `مبلغ (${currencyLabel(currency)})`;
}

export function resultError(result: ActionResult): string {
  if (result.ok) return "";
  return result.error;
}
