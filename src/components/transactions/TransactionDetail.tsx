"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useModal } from "@/components/modals/ModalContext";
import { useDataAdapter } from "@/lib/adapter/context";
import { categoryMeta, categoryTypeLabel } from "@/lib/constants";
import { currencyLabel, formatMoney } from "@/lib/currency";
import { formatClock, formatJalali, toISODateInput } from "@/lib/format";
import { NamedIcon } from "@/components/ui/Icon";
import type { TransactionDetailData } from "@/components/modals/types";

export function TransactionDetail({ data }: { data: TransactionDetailData }) {
  const { open, currency } = useModal();
  const adapter = useDataAdapter();
  const meta = categoryMeta(data.category);
  const income = data.type === "INCOME";

  return (
    <div className="txd">
      <div className="txd-top">
        <span className="ic" style={{ ["--c" as string]: meta.color }}>
          <NamedIcon name={meta.icon} />
        </span>
        <div className="txd-main">
          <b>{data.title}</b>
          <div className="txd-badges">
            <span
              className={`pill ${
                meta.excludeFromReports ? "b" : income ? "g" : "r"
              }`}
            >
              {categoryTypeLabel(data.type, meta.excludeFromReports)}
            </span>
            <span className="tag">{meta.label}</span>
          </div>
        </div>
        <b className={`txd-amount ${income ? "pos" : "neg"}`}>
          {income ? "+" : "−"} {formatMoney(data.amount, currency)}
          <small>{currencyLabel(currency)}</small>
        </b>
      </div>

      <dl className="txd-facts">
        <div>
          <dt>تاریخ</dt>
          <dd>{formatJalali(data.date)}</dd>
        </div>
        <div>
          <dt>ساعت ثبت</dt>
          <dd>
            <span dir="ltr">{formatClock(data.createdAt)}</span>
          </dd>
        </div>
        {data.walletName ? (
          <div>
            <dt>کیف پول</dt>
            <dd>{data.walletName}</dd>
          </div>
        ) : null}
      </dl>

      {meta.excludeFromReports ? (
        <p className="txd-flag">
          این تراکنش موجودی کیف پول را تغییر می‌دهد، ولی در درآمد/هزینه و گزارش‌ها حساب نمی‌شود.
        </p>
      ) : null}

      <div className="txd-note">
        <small>یادداشت</small>
        {data.note ? (
          <p>{data.note}</p>
        ) : (
          <p className="is-empty">یادداشتی ثبت نشده است</p>
        )}
      </div>

      <div className="txd-actions">
        <button
          type="button"
          className="btn ghost sm"
          onClick={() =>
            open({
              kind: "transaction",
              data: {
                id: data.id,
                title: data.title,
                amount: data.amount,
                type: data.type,
                category: data.category,
                date: toISODateInput(new Date(data.date)),
                note: data.note,
              },
            })
          }
        >
          <Pencil />
          ویرایش
        </button>
        <button
          type="button"
          className="btn ghost sm del"
          onClick={() =>
            open({
              kind: "delete",
              data: {
                title: "حذف تراکنش",
                message: `تراکنش «${data.title}» حذف شود؟ این عمل قابل بازگشت نیست.`,
                run: () => adapter.transactions.remove(data.id),
                local: adapter.mode === "local",
              },
            })
          }
        >
          <Trash2 />
          حذف
        </button>
      </div>
    </div>
  );
}
