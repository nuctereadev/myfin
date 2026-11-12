"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useModal } from "@/components/modals/ModalProvider";
import { deleteInvestment } from "@/lib/actions";
import { toISODateInput } from "@/lib/format";
import type { InvestmentDto } from "@/lib/data";

export function InvestmentActions({ investment }: { investment: InvestmentDto }) {
  const { open } = useModal();

  return (
    <div className="tacts">
      <button
        type="button"
        className="tact"
        title="ویرایش"
        aria-label="ویرایش سرمایه‌گذاری"
        onClick={() =>
          open({
            kind: "investment",
            data: {
              id: investment.id,
              name: investment.name,
              kind: investment.kind,
              amountInvested: investment.amountInvested,
              currentValue: investment.currentValue,
              purchasedAt: toISODateInput(new Date(investment.purchasedAt)),
              note: investment.note,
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
        aria-label="حذف سرمایه‌گذاری"
        onClick={() =>
          open({
            kind: "delete",
            data: {
              title: "حذف سرمایه‌گذاری",
              message: `سرمایه‌گذاری «${investment.name}» حذف شود؟`,
              run: () => deleteInvestment(investment.id),
            },
          })
        }
      >
        <Trash2 />
      </button>
    </div>
  );
}
