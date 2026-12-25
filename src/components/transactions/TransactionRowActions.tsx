"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useModal } from "@/components/modals/ModalContext";
import { useDataAdapter } from "@/lib/adapter/context";
import { toISODateInput } from "@/lib/format";
import type { TransactionDto } from "@/lib/types";

export function TransactionRowActions({ transaction }: { transaction: TransactionDto }) {
  const { open } = useModal();
  const adapter = useDataAdapter();

  return (
    <div className="tacts">
      <button
        type="button"
        className="tact"
        aria-label="ویرایش تراکنش"
        title="ویرایش"
        onClick={() =>
          open({
            kind: "transaction",
            data: {
              id: transaction.id,
              title: transaction.title,
              amount: transaction.amount,
              type: transaction.type,
              category: transaction.category,
              date: toISODateInput(new Date(transaction.date)),
              note: transaction.note,
            },
          })
        }
      >
        <Pencil />
      </button>
      <button
        type="button"
        className="tact del"
        aria-label="حذف تراکنش"
        title="حذف"
        onClick={() =>
          open({
            kind: "delete",
            data: {
              title: "حذف تراکنش",
              message: `تراکنش «${transaction.title}» حذف شود؟ این عمل قابل بازگشت نیست.`,
              run: () => adapter.transactions.remove(transaction.id),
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
