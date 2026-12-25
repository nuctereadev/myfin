"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useModal } from "@/components/modals/ModalProvider";
import { deleteTransaction } from "@/lib/local/transaction-client";
import { toISODateInput } from "@/lib/format";
import type { TransactionDto } from "@/lib/local/transactions";

export function TransactionRowActions({ transaction }: { transaction: TransactionDto }) {
  const { open } = useModal();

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
              run: () => deleteTransaction(transaction.id),
              local: true,
            },
          })
        }
      >
        <Trash2 />
      </button>
    </div>
  );
}
