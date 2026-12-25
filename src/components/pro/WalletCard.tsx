"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Archive,
  ArrowLeftRight,
  Eye,
  EyeOff,
  Pin,
  Plus,
  RotateCcw,
  Scale,
  Trash2,
} from "lucide-react";
import { useDataAdapter } from "@/lib/adapter/context";
import { walletDetailHref } from "@/lib/adapter/routes";
import { useModal } from "@/components/modals/ModalContext";
import { useToast } from "@/components/providers/ToastProvider";
import { formatMoney, type Currency } from "@/lib/currency";
import { fa } from "@/lib/format";
import { NamedIcon } from "@/components/ui/Icon";
import { walletDisplayMeta } from "@/lib/pro-constants";

export interface WalletCardProps {
  wallet: {
    id: string;
    name: string;
    type: string;
    customType: string | null;
    icon: string | null;
    color: string | null;
    currency: string;
    balance: number;
    initialBalance: number;
    outstanding: number;
    groupId: string | null;
    groupName: string | null;
    isPrimary: boolean;
    isHidden: boolean;
    archivedAt: string | null;
    transactionCount: number;
    canDelete: boolean;
    role: string;
  };
  currency: Currency;
  onTransfer?: (walletId: string) => void;
}

export function WalletCard({ wallet, currency, onTransfer }: WalletCardProps) {
  const { toast } = useToast();
  const { open } = useModal();
  const adapter = useDataAdapter();
  const [busy, setBusy] = useState(false);
  const meta = walletDisplayMeta(
    wallet.type,
    wallet.customType,
    wallet.icon,
    wallet.color,
  );
  const unit = currency === "RIAL" ? "ریال" : "تومان";
  const archived = Boolean(wallet.archivedAt);

  async function run(fn: () => Promise<{ ok: boolean; error?: string }>) {
    setBusy(true);
    try {
      const result = await fn();
      if (result.ok) {
        adapter.refresh();
      } else {
        toast(result.error ?? "خطا در انجام عملیات", "error");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <article
      className={`wal-card${wallet.isPrimary && !archived ? " primary" : ""}${
        archived ? " archived" : ""
      }`}
      style={{ ["--wc" as string]: meta.color }}
    >
      <div className="wal-card-top">
        <Link className="wal-card-id" href={walletDetailHref(wallet.id, adapter.mode)}>
          <span className="wal-card-ic">
            <NamedIcon name={wallet.icon ?? meta.icon} />
          </span>
          <span className="wal-card-title">
            <b>{wallet.name}</b>
            <small>
              {meta.label}
              {wallet.groupName ? ` • ${wallet.groupName}` : ""}
            </small>
          </span>
        </Link>

        <div className="wal-card-tools">
          {archived ? (
            <>
              <button
                type="button"
                className="tact"
                title="بازگردانی از بایگانی"
                aria-label="بازگردانی از بایگانی"
                onClick={() => run(() => adapter.wallets.restoreWallet(wallet.id))}
                disabled={busy}
              >
                <RotateCcw />
              </button>
              {wallet.canDelete ? (
                <button
                  type="button"
                  className="tact del"
                  title="حذف کامل کیف پول (بدون سابقه مالی)"
                  aria-label="حذف کامل کیف پول"
                  disabled={busy}
                  onClick={() =>
                    open({
                      kind: "delete",
                      data: {
                        title: "حذف کامل کیف پول",
                        message: `کیف پول «${wallet.name}» برای همیشه حذف شود؟ این کیف پول سابقه مالی ندارد، ولی حذف قابل بازگشت نیست.`,
                        run: () => adapter.wallets.deleteWallet(wallet.id),
                        local: adapter.mode === "local",
                      },
                    })
                  }
                >
                  <Trash2 />
                </button>
              ) : null}
            </>
          ) : (
            <>
              <button
                type="button"
                className={`tact${wallet.isPrimary ? " on" : ""}`}
                title={wallet.isPrimary ? "کیف پول اصلی است" : "تعیین به عنوان کیف پول اصلی"}
                aria-label="تعیین به عنوان کیف پول اصلی"
                onClick={() => run(() => adapter.wallets.setPrimaryWallet(wallet.id))}
                disabled={busy || wallet.isPrimary}
              >
                <Pin />
              </button>
              <button
                type="button"
                className={`tact${wallet.isHidden ? " on" : ""}`}
                title={wallet.isHidden ? "نمایش در داشبورد" : "مخفی کردن از داشبورد"}
                aria-label="تغییر نمایش در داشبورد"
                onClick={() => run(() => adapter.wallets.setWalletVisibility(wallet.id, !wallet.isHidden))}
                disabled={busy}
              >
                {wallet.isHidden ? <EyeOff /> : <Eye />}
              </button>
              {wallet.canDelete ? (
                <button
                  type="button"
                  className="tact del"
                  title="حذف کامل کیف پول (بدون سابقه مالی)"
                  aria-label="حذف کامل کیف پول"
                  disabled={busy}
                  onClick={() =>
                    open({
                      kind: "delete",
                      data: {
                        title: "حذف کامل کیف پول",
                        message: `کیف پول «${wallet.name}» برای همیشه حذف شود؟ این کیف پول سابقه مالی ندارد، ولی حذف قابل بازگشت نیست.`,
                        run: () => adapter.wallets.deleteWallet(wallet.id),
                        local: adapter.mode === "local",
                      },
                    })
                  }
                >
                  <Trash2 />
                </button>
              ) : (
                <button
                  type="button"
                  className="tact del"
                  title="بایگانی کیف پول (سابقه مالی دارد)"
                  aria-label="بایگانی کیف پول"
                  disabled={busy}
                  onClick={() =>
                    open({
                      kind: "delete",
                      data: {
                        title: "بایگانی کیف پول",
                        message: `کیف پول «${wallet.name}» سابقه مالی دارد؛ به‌جای حذف بایگانی می‌شود. موجودی و سابقه آن حفظ می‌شود و فقط از گزینه‌های ثبت جدید حذف می‌شود.`,
                        run: () => adapter.wallets.archiveWallet(wallet.id),
                        local: adapter.mode === "local",
                      },
                    })
                  }
                >
                  <Archive />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <Link className="wal-card-balance" href={walletDetailHref(wallet.id, adapter.mode)}>
        <small>موجودی حساب</small>
        <b className={wallet.balance < 0 ? "neg" : undefined}>
          {formatMoney(wallet.balance, currency)}
          <em>{unit}</em>
        </b>
        {wallet.outstanding > 0 ? (
          <span className="wal-card-debt">
            بدهی کارت اعتباری: {formatMoney(wallet.outstanding, currency)}
          </span>
        ) : null}
      </Link>

      <div className="wal-card-meta">
        {wallet.isPrimary && !archived ? <span className="pill p">اصلی</span> : null}
        {archived ? <span className="pill n">بایگانی</span> : null}
        {wallet.isHidden && !archived ? <span className="pill n">مخفی</span> : null}
        {wallet.role === "credit" ? <span className="pill r">کارت اعتباری</span> : null}
        <span className="pill n">{fa(wallet.transactionCount)} تراکنش</span>
      </div>

      {!archived ? (
        <div className="wal-card-actions">
          <button
            type="button"
            className="btn sm"
            onClick={() => open({ kind: "transaction", presetWalletId: wallet.id })}
          >
            <Plus size={14} />
            ثبت تراکنش
          </button>
          {onTransfer ? (
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => onTransfer(wallet.id)}
              title="انتقال پول به حساب دیگر خودتان"
            >
              <ArrowLeftRight size={14} />
              انتقال
            </button>
          ) : null}
          <Link className="btn ghost sm" href={`/reconciliation?wallet=${wallet.id}`}>
            <Scale size={14} />
            تطبیق
          </Link>
        </div>
      ) : null}
    </article>
  );
}
