"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useModal } from "@/components/modals/ModalContext";
import { useDataAdapter } from "@/lib/adapter/context";
import { toISODateInput } from "@/lib/format";
import type { LocalInvestmentDto as InvestmentDto } from "@/lib/local/investments";

export function InvestmentActions({ investment }: { investment: InvestmentDto }) {
  const { open } = useModal();
  const adapter = useDataAdapter();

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
              run: () => adapter.investments.remove(investment.id),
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
