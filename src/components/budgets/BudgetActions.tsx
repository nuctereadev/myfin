"use client";

import { Archive, ArrowLeftRight, Pencil, Trash2 } from "lucide-react";
import { useModal } from "@/components/modals/ModalContext";
import { useToast } from "@/components/providers/ToastProvider";
import { useDataAdapter } from "@/lib/adapter/context";
import { useTransition } from "react";
import type { LocalEnvelopeRow } from "@/lib/local/envelopes";

export function BudgetActions({
  budget,
  siblings,
}: {
  budget: LocalEnvelopeRow;
  siblings: LocalEnvelopeRow[];
}) {
  const { open } = useModal();
  const { toast } = useToast();
  const adapter = useDataAdapter();
  const [pending, startTransition] = useTransition();

  function archive() {
    startTransition(async () => {
      const result = await adapter.budgets.archive(budget.id);
      if (result.ok) adapter.refresh();
      toast(result.ok ? "بودجه بایگانی شد" : result.error, result.ok ? "success" : "error");
    });
  }

  return (
    <div className="tacts">
      <button
        type="button"
        className="tact"
        title="انتقال بین بودجه‌ها"
        aria-label="انتقال بین بودجه‌ها"
        onClick={() =>
          open({
            kind: "transfer",
            data: {
              fromBudgetId: budget.id,
              budgets: siblings.map((row) => ({
                id: row.id,
                label: row.label,
                remaining: Math.max(0, row.remaining),
              })),
            },
          })
        }
      >
        <ArrowLeftRight />
      </button>
      <button
        type="button"
        className="tact"
        title="ویرایش بودجه"
        aria-label="ویرایش بودجه"
        onClick={() =>
          open({
            kind: "budget",
            data: {
              id: budget.id,
              category: budget.category,
              limitAmount: budget.limit,
              allocatedAmount: budget.allocated,
              periodType: budget.periodType,
              rollover: budget.rollover,
              isRecurring: budget.isRecurring,
              note: budget.note,
            },
          })
        }
      >
        <Pencil />
      </button>
      <button
        type="button"
        className="tact"
        title="بایگانی"
        aria-label="بایگانی بودجه"
        disabled={pending}
        onClick={archive}
      >
        <Archive />
      </button>
      <button
        type="button"
        className="tact del"
        title="حذف بودجه"
        aria-label="حذف بودجه"
        onClick={() =>
          open({
            kind: "delete",
            data: {
              title: "حذف بودجه",
              message: `بودجه دسته «${budget.label}» حذف شود؟ تراکنش‌های ثبت‌شده حذف نمی‌شوند اما ارتباطشان با این بودجه قطع می‌شود.`,
              run: () => adapter.budgets.remove(budget.id),
              local: adapter.mode === "local",
            },
          })
        }
      >
        <Trash2 />
      </button>
    </div>
  );
}
