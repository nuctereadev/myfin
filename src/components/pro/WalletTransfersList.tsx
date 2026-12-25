"use client";

import { useModal } from "@/components/modals/ModalContext";
import { useDataAdapter } from "@/lib/adapter/context";
import { formatJalali } from "@/lib/format";
import { formatMoney, type Currency } from "@/lib/currency";
import { NamedIcon } from "@/components/ui/Icon";
import { X } from "lucide-react";

export interface TransferListItem {
  id: string;
  direction: "IN" | "OUT";
  otherWalletId: string;
  otherWalletName: string;
  amount: number;
  date: string;
  note: string | null;
  reference: string | null;
  cancelledAt: string | null;
}

export function WalletTransfersList({
  transfers,
  currency,
}: {
  transfers: TransferListItem[];
  currency: Currency;
}) {
  const { open } = useModal();
  const adapter = useDataAdapter();

  if (transfers.length === 0) {
    return (
      <p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>
        انتقالی ثبت نشده است.
      </p>
    );
  }

  return (
    <ul className="list wal-transfer-list">
      {transfers.map((transfer) => {
        const out = transfer.direction === "OUT";
        const cancelled = Boolean(transfer.cancelledAt);
        return (
          <li
            className={`row wal-transfer${cancelled ? " cancelled" : ""}`}
            key={`${transfer.direction}-${transfer.id}`}
          >
            <span className={`ic${out ? " out" : " in"}`}>
              <NamedIcon name={out ? "ArrowUpRight" : "ArrowDownLeft"} />
            </span>
            <div className="wal-transfer-main">
              <b>
                {out ? `به ${transfer.otherWalletName}` : `از ${transfer.otherWalletName}`}
              </b>
              <small>
                {formatJalali(transfer.date)}
                {transfer.reference ? ` • ${transfer.reference}` : ""}
                {cancelled ? " • لغو شده" : ""}
              </small>
              {transfer.note ? <small style={{ display: "block" }}>{transfer.note}</small> : null}
            </div>
            <b className={cancelled ? "muted" : out ? "neg" : "pos"}>
              {out ? "−" : "+"}
              {formatMoney(transfer.amount, currency)}
            </b>
            {!cancelled ? (
              <button
                type="button"
                className="tact del"
                title="لغو انتقال"
                aria-label="لغو انتقال"
                onClick={() =>
                  open({
                    kind: "delete",
                    data: {
                      title: "لغو انتقال",
                      message: `انتقال ${formatMoney(transfer.amount, currency)} ${
                        out ? "به" : "از"
                      } «${transfer.otherWalletName}» لغو شود؟ اثر آن از موجودی هر دو حساب برداشته می‌شود.`,
                      run: () => adapter.wallets.cancelWalletTransfer(transfer.id),
                      local: adapter.mode === "local",
                    },
                  })
                }
              >
                <X />
              </button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
