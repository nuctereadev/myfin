"use client";

import { useModal } from "@/components/modals/ModalProvider";
import { categoryMeta } from "@/lib/constants";
import { currencyLabel, formatMoney, type Currency } from "@/lib/currency";
import { formatJalali } from "@/lib/format";
import { NamedIcon } from "@/components/ui/Icon";
import { TransactionRowActions } from "./TransactionRowActions";
import type { TransactionDto } from "@/lib/data";

export function TransactionTable({
  transactions,
  currency,
}: {
  transactions: TransactionDto[];
  currency: Currency;
}) {
  const { open } = useModal();

  function openDetail(transaction: TransactionDto) {
    open({
      kind: "transactionDetail",
      data: {
        id: transaction.id,
        title: transaction.title,
        amount: transaction.amount,
        type: transaction.type,
        category: transaction.category,
        date: transaction.date,
        createdAt: transaction.createdAt,
        note: transaction.note,
        walletName: transaction.walletName ?? null,
      },
    });
  }

  return (
    <div className="tw">
      <table>
        <thead>
          <tr>
            <th>عنوان</th>
            <th>تاریخ</th>
            <th>دسته‌بندی</th>
            <th>مبلغ</th>
            <th aria-label="عملیات" />
          </tr>
        </thead>
        <tbody>
          {transactions.map((transaction) => {
            const meta = categoryMeta(transaction.category);
            return (
              <tr
                key={transaction.id}
                className="tx-row"
                tabIndex={0}
                onClick={() => openDetail(transaction)}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    openDetail(transaction);
                  }
                }}
              >
                <td>
                  <div className="c">
                    <span
                      className="ic"
                      style={{ ["--c" as string]: meta.color }}
                    >
                      <NamedIcon name={meta.icon} />
                    </span>
                    <div>
                      <b>{transaction.title}</b>
                      <small
                        className={transaction.type === "INCOME" ? "pos" : "neg"}
                        style={{ display: "block", fontWeight: 600 }}
                      >
                                                  {transaction.type === "INCOME"
                            ? meta.excludeFromReports
                              ? "ورود پول"
                              : "درآمد"
                            : "هزینه"}
                      </small>
                    </div>
                  </div>
                </td>
                <td>
                  <span className="muted">{formatJalali(transaction.date)}</span>
                </td>
                <td>
                  <span className="tag">{meta.label}</span>
                </td>
                <td>
                  <b className={transaction.type === "INCOME" ? "pos" : "neg"}>
                    {transaction.type === "INCOME" ? "+" : "−"}{" "}
                    {formatMoney(transaction.amount, currency)}
                  </b>
                  <small style={{ display: "block" }}>
                    {currencyLabel(currency)}
                  </small>
                </td>
                <td
                  onClick={(event) => event.stopPropagation()}
                  onKeyDown={(event) => event.stopPropagation()}
                >
                  <TransactionRowActions transaction={transaction} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
