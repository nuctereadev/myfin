"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { useModal } from "@/components/modals/ModalProvider";
import { useToast } from "@/components/providers/ToastProvider";
import {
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

  return (
    <div className="tacts">
      {payment.status === "PAID" ? (
        <button
          type="button"
          className="tact"
          title="لغو تسویه"
          aria-label="لغو تسویه"
          disabled={pending}
          onClick={() => run(() => markPaymentUnpaid(payment.id), "تسویه لغو شد")}
        >
          <RotateCcw />
        </button>
      ) : (
        <button
          type="button"
          className="tact"
          title="تسویه شد"
          aria-label="تسویه شد"
          disabled={pending}
          onClick={() => run(() => markPaymentPaid(payment.id), "پرداخت تسویه شد")}
        >
          <Check />
        </button>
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
                payment.status === "PAID"
                  ? "هزینه ثبت‌شده بابت تسویه آن هم حذف خواهد شد."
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
