"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, Check, CreditCard, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { useModal } from "@/components/modals/ModalProvider";
import { useToast } from "@/components/providers/ToastProvider";
import {
  cancelPayment,
  deletePayment,
  markPaymentPaid,
  markPaymentUnpaid,
} from "@/lib/actions";
import { toISODateInput } from "@/lib/format";
import type { PaymentDto } from "@/lib/data";
import type { ActionResult } from "@/lib/validations";

export function PaymentActions({ payment }: { payment: PaymentDto }) {
  const { open } = useModal();
  const { toast } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function run(action: () => Promise<ActionResult>, successMessage: string) {
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        toast(result.error, "error");
        return;
      }
      toast(successMessage);
      router.refresh();
    });
  }

  const settled = payment.status === "PAID";
  const cancelled = payment.status === "CANCELLED";

  return (
    <div className="tacts">
      {cancelled ? null : settled ? (
        <button
          type="button"
          className="tact"
          title="لغو تسویه"
          aria-label="لغو تسویه"
          disabled={pending}
          onClick={() =>
            open({
              kind: "delete",
              data: {
                title: "لغو تسویه پرداخت",
                message: `تسویه «${payment.title}» لغو شود؟ تراکنش‌های ثبت‌شده بابت این پرداخت حذف می‌شوند.`,
                run: () => markPaymentUnpaid(payment.id),
              },
            })
          }
        >
          <RotateCcw />
        </button>
      ) : (
        <>
          <button
            type="button"
            className="tact"
            title={payment.paidAmount > 0 ? "ادامه پرداخت" : "پرداخت"}
            aria-label="پرداخت"
            disabled={pending}
            onClick={() =>
              open({
                kind: "pay",
                data: {
                  id: payment.id,
                  title: payment.title,
                  amount: payment.amount,
                  paidAmount: payment.paidAmount,
                  remaining: payment.remaining,
                },
              })
            }
          >
            <CreditCard />
          </button>
          {payment.paidAmount === 0 ? (
            <button
              type="button"
              className="tact"
              title="تسویه کامل"
              aria-label="تسویه کامل"
              disabled={pending}
              onClick={() => run(() => markPaymentPaid(payment.id), "پرداخت تسویه شد")}
            >
              <Check />
              <span className="sr-only">تسویه</span>
            </button>
          ) : null}
          <button
            type="button"
            className="tact"
            title="لغو پرداخت"
            aria-label="لغو پرداخت"
            disabled={pending}
            onClick={() => run(() => cancelPayment(payment.id), "پرداخت لغو شد")}
          >
            <Ban />
          </button>
        </>
      )}

      <button
        type="button"
        className="tact"
        title="ویرایش"
        aria-label="ویرایش پرداخت"
        onClick={() =>
          open({
            kind: "payment",
            data: {
              id: payment.id,
              title: payment.title,
              amount: payment.amount,
              dueDate: toISODateInput(new Date(payment.dueDate)),
              kind: payment.kind,
              recurring: payment.recurring,
              note: payment.note,
            },
          })
        }
      >
        <Pencil />
      </button>

      <button
        type="button"
        className="tact del"
        title="حذف"
        aria-label="حذف پرداخت"
        onClick={() =>
          open({
            kind: "delete",
            data: {
              title: "حذف پرداخت",
              message: `پرداخت «${payment.title}» حذف شود؟ ${
                payment.paidAmount > 0
                  ? "تراکنش‌های ثبت‌شده بابت تسویه آن هم حذف خواهند شد."
                  : ""
              }`,
              run: () => deletePayment(payment.id),
            },
          })
        }
      >
        <Trash2 />
      </button>
    </div>
  );
}
