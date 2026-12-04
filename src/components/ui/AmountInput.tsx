"use client";

import { toFaDigits } from "@/lib/format";

const PERSIAN = "۰۱۲۳۴۵۶۷۸۹";
const ARABIC = "٠١٢٣٤٥٦٧٨٩";

/** Normalize Persian/Arabic digits to ASCII digits and keep numbers only. */
function toRawNumber(value: string): string {
  const normalized = value
    .replace(/[۰-۹]/g, (digit) => String(PERSIAN.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String(ARABIC.indexOf(digit)))
    .replace(/[^\d]/g, "");
  return normalized.replace(/^0+(?=\d)/, "");
}

/** Group digits with the Persian thousands separator and Persian numerals. */
function formatAmount(raw: string): string {
  if (!raw) return "";
  return toFaDigits(raw.replace(/\B(?=(\d{3})+(?!\d))/g, "٬"));
}

export function AmountInput({
  id,
  value,
  onChange,
  placeholder = "۰",
  autoFocus,
  ariaLabel,
  disabled = false,
}: {
  id?: string;
  /** Raw amount as ASCII digits (without separators). */
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  const raw = toRawNumber(value);

  return (
    <input
      id={id}
      value={formatAmount(raw)}
      onChange={(event) => onChange(toRawNumber(event.target.value))}
      inputMode="numeric"
      placeholder={placeholder}
      dir="ltr"
      autoComplete="off"
      autoFocus={autoFocus}
      aria-label={ariaLabel}
      disabled={disabled}
      style={{ textAlign: "end" }}
    />
  );
}
