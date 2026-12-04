"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, Eye, EyeOff, Pin, PinOff, Plus, Scale } from "lucide-react";
import {
  archiveWallet,
  restoreWallet,
  setPrimaryWallet,
  setWalletVisibility,
} from "@/lib/pro-actions";
import { useModal } from "@/components/modals/ModalProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { formatMoney } from "@/lib/currency";
import type { Currency } from "@/lib/currency";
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
    role: string;
  };
  currency: Currency;
  onChange: () => void;
}

export function WalletCard({ wallet, currency, onChange }: WalletCardProps) {
  const { toast } = useToast();
  const { open } = useModal();
  const router = useRouter();
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const meta = walletDisplayMeta(
    wallet.type,
    wallet.customType,
    wallet.icon,
    wallet.color,
  );
  const unit = currency === "RIAL" ? "ریال" : "تومان";

  async function run(fn: () => Promise<{ ok: boolean; error?: string }>) {
    setPending((p) => ({ ...p, [wallet.id]: true }));
    try {
      const result = await fn();
      if (result.ok) {
        onChange();
      } else {
        toast(result.error ?? "خطا در انجام عملیات", "error");
      }
    } finally {
      setPending((p) => ({ ...p, [wallet.id]: false }));
    }
  }

  return (
    <Link
      className="card"
      href={`/wallets/${wallet.id}`}
      style={{ display: "block", position: "relative" }}
    >
      <div className="spread" style={{ padding: "14px 16px" }}>
        <span className="ic" style={{ ["--c" as string]: meta.color }}>
          <NamedIcon name={wallet.icon ?? meta.icon} />
        </span>
        <span
          className={`pill ${
            wallet.archivedAt
              ? "n"
              : wallet.role === "credit"
                ? "r"
                : "g"
          }`}
        >
          {wallet.archivedAt ? "بایگانی" : wallet.role === "credit" ? "اعتباری" : "فعال"}
        </span>
      </div>

      <h3 style={{ margin: "12px 16px 0" }}>{wallet.name}</h3>
      {wallet.groupName && (
        <small
          className="muted"
          style={{ margin: "0 16px 4px", display: "block", fontSize: 11.5 }}
        >
          <NamedIcon name="Folder" /> {wallet.groupName}
        </small>
      )}
      <b
        className="big"
        style={{
          display: "block",
          margin: "0 16px 8px",
          color: wallet.outstanding > 0 ? "#F05270" : undefined,
        }}
      >
        {formatMoney(wallet.balance, currency)} {unit}
        {wallet.outstanding > 0 && (
          <span style={{ fontSize: 12, color: "#F05270", marginLeft: 6 }}>
            بدهی {formatMoney(wallet.outstanding, currency)}
          </span>
        )}
      </b>

      <div className="tacts" style={{ padding: "0 16px 12px" }}>
        {wallet.archivedAt ? (
          <button
            type="button"
            className="tact ghost"
            title="بازگردانی از بایگانی"
            onClick={(event) => {
              event.preventDefault();
              run(() => restoreWallet(wallet.id));
            }}
            disabled={pending[wallet.id]}
          >
            <Eye size={15} />
          </button>
        ) : (
          <>
            <button
              type="button"
              className={`tact ${wallet.isPrimary ? "on" : ""}`}
              title={wallet.isPrimary ? "کیف پول اصلی است" : "تعین به عنوان اصلی"}
              onClick={(event) => {
                event.preventDefault();
                run(() => setPrimaryWallet(wallet.id));
              }}
              disabled={pending[wallet.id] || wallet.isPrimary}
            >
              {wallet.isPrimary ? <PinOff /> : <Pin />}
            </button>
            <button
              type="button"
              className={`tact ${wallet.isHidden ? "on" : ""}`}
              title={wallet.isHidden ? "نمایش در داشبورد" : "مخفی از داشبورد"}
              onClick={(event) => {
                event.preventDefault();
                run(() => setWalletVisibility(wallet.id, !wallet.isHidden));
              }}
              disabled={pending[wallet.id]}
            >
              {wallet.isHidden ? <EyeOff /> : <Eye />}
            </button>
            <button
              type="button"
              className="tact del"
              title="بایگانی کیف پول"
              onClick={(event) => {
                event.preventDefault();
                run(() => archiveWallet(wallet.id));
              }}
              disabled={pending[wallet.id]}
            >
              <Archive />
            </button>
          </>
        )}
      </div>

      {wallet.archivedAt ? null : (
        <div className="wallet-quick-actions">
          <button
            type="button"
            className="btn sm"
            title="ثبت تراکنش در این کیف پول"
            onClick={(event) => {
              event.preventDefault();
              open({ kind: "transaction", presetWalletId: wallet.id });
            }}
          >
            <Plus size={14} />
            ثبت تراکنش
          </button>
          <button
            type="button"
            className="btn ghost sm"
            title="تطبیق و اصلاح موجودی این کیف پول"
            onClick={(event) => {
              event.preventDefault();
              router.push(`/reconciliation?wallet=${wallet.id}`);
            }}
          >
            <Scale size={14} />
            تطبیق و اصلاح موجودی
          </button>
        </div>
      )}
    </Link>
  );
}
