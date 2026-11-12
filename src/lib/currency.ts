import { fa } from "./format";

export type Currency = "TOMAN" | "RIAL";

/** Rial is displayed as Toman × 10; stored amounts are always whole Toman. */
export function displayAmount(amountToman: number, currency: Currency): number {
  return currency === "RIAL" ? amountToman * 10 : amountToman;
}

export function currencyLabel(currency: Currency): string {
  return currency === "RIAL" ? "ریال" : "تومان";
}

export function formatMoney(amountToman: number, currency: Currency): string {
  return fa(displayAmount(amountToman, currency));
}

export function formatMoneyWithUnit(amountToman: number, currency: Currency): string {
  return `${formatMoney(amountToman, currency)} ${currencyLabel(currency)}`;
}

/** Convert an amount typed in the display currency back to stored Toman. */
export function toStorageAmount(amount: number, currency: Currency): number {
  return currency === "RIAL" ? Math.round(amount / 10) : Math.round(amount);
}

export function toDisplayInput(amountToman: number, currency: Currency): string {
  return String(displayAmount(amountToman, currency));
}
