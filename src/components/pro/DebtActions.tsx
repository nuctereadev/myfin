"use client";

import { Ban, RotateCcw } from "lucide-react";
import { useModal } from "@/components/modals/ModalProvider";
import { cancelDebt, reverseDebtPayment } from "@/lib/pro-actions";
import { formatMoney, type Currency } from "@/lib/currency";

export function CancelDebtButton({
  id,
  title,
  disabled,
}: {
  id: string;
  title: string;
  disabled: boolean;
}) {
  const { open } = useModal();
  return (
    <button
      type="button"
      className="btn ghost sm"
      disabled={disabled}
      onClick={() =>
        open({
          kind: "delete",
          data: {
            title: "لغو بدهی/طلب",
            message: `«${title}» لغو شود؟ بدهی‌های دارای پرداخت قابل لغو نیستند و سابقه پرداخت حذف نمی‌شود.`,
            run: () => cancelDebt(id),
          },
        })
      }
    >
      <Ban size={15} />
      لغو بدهی/طلب
    </button>
  );
}

export function ReverseDebtPaymentButton({
  paymentId,
  amount,
  currency,
}: {
  paymentId: string;
  amount: number;
  currency: Currency;
}) {
  const { open } = useModal();
  return (
    <button
      type="button"
      className="tact"
      title="برگشت پرداخت"
      aria-label="برگشت پرداخت"
      onClick={() =>
        open({
          kind: "delete",
          data: {
            title: "برگشت پرداخت",
            message: `پرداخت ${formatMoney(amount, currency)} برگشت بخورد؟ تراکنش مربوط به‌صورت نرم حذف و موجودی کیف پول اصلاح می‌شود.`,
            run: () => reverseDebtPayment(paymentId),
          },
        })
      }
    >
      <RotateCcw />
    </button>
  );
}
