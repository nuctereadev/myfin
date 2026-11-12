"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useModal } from "@/components/modals/ModalProvider";
import { deleteBudget } from "@/lib/actions";
import type { BudgetRow } from "@/lib/data";

export function BudgetActions({ budget }: { budget: BudgetRow }) {
  const { open } = useModal();

  return (
    <div className="tacts">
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
              limitAmount: budget.limitAmount,
            },
          })
        }
      >
        <Pencil />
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
              message: `بودجه دسته «${budget.label}» برای این ماه حذف شود؟`,
              run: () => deleteBudget(budget.id),
            },
          })
        }
      >
        <Trash2 />
      </button>
    </div>
  );
}
