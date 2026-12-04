"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Wallet as WalletIcon } from "lucide-react";
import { createWallet } from "@/lib/pro-actions";
import { useToast } from "@/components/providers/ToastProvider";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { NamedIcon } from "@/components/ui/Icon";
import { ProGate } from "@/components/pro/ProGate";
import { WalletForm } from "@/components/pro/WalletForm";
import { WalletCard } from "@/components/pro/WalletCard";
import type { Currency } from "@/lib/currency";
import { walletMeta } from "@/lib/pro-constants";
import { fa, formatJalali } from "@/lib/format";
import { formatMoney } from "@/lib/currency";

interface WalletsPageShellProps {
  userId: string;
  overview: {
    wallets: Array<{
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
      isPrimary: boolean;
      isHidden: boolean;
      archivedAt: string | null;
      transactionCount: number;
      groupId: string | null;
      groupName: string | null;
      role: string;
      sortOrder: number;
    }>;
    groups: Array<{
      id: string;
      name: string;
      color: string | null;
      icon: string | null;
      walletCount: number;
    }>;
    unassignedCash: number;
    totalCash: number;
    totalBank: number;
    totalSavings: number;
    totalInvestments: number;
    totalAssets: number;
    totalLiabilities: number;
    activeCount: number;
    archivedCount: number;
    primaryWalletId: string | null;
  };
  entitlements: { multipleWallets: boolean; walletGroups: boolean };
  currency: string;
  unit: string;
  active: WalletsPageShellProps["overview"]["wallets"];
}

export function WalletsPageShell({
  overview,
  entitlements,
  currency,
  unit,
  active,
}: WalletsPageShellProps) {
  const { toast } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [openForm, setOpenForm] = useState(false);

  async function handleCreate(formData: FormData) {
    const name = formData.get("name") as string;
    const type = (formData.get("type") as string) ?? "CASH";
    const initialBalance = Number(formData.get("initialBalance") ?? 0);
    const description = (formData.get("description") as string) || null;

    startTransition(async () => {
      const result = await createWallet({
        name,
        type,
        initialBalance,
        currency,
        description,
      });
      if (result.ok) {
        setOpenForm(false);
        toast("کیف پول با موفقیت ساخته شد", "success");
        // Refresh the server-rendered list so the new wallet appears without
        // a manual page reload.
        router.refresh();
      } else {
        toast(result.error ?? "خطا در ساخت کیف پول", "error");
      }
    });
  }

  return (
    <div>
      <PageHeader
        title="کیف پول‌ها"
        subtitle={
          overview.wallets.length === 0
            ? "هنوز کیف پولی ثبت نکرده‌ای"
            : `${fa(active.length)} کیف پول فعال • ${fa(
                overview.wallets.length - active.length,
              )} بایگانی`
        }
        actions={
          <Link className="btn ghost" href="/reconciliation">
            تطبیق موجودی
          </Link>
        }
      />

      <ProGate
        enabled={entitlements.multipleWallets}
        title="چند کیف پول فقط با اشتراک حرفه‌ای است"
        description="با ارتقا به MyFin Pro می‌توانید چند حساب و کیف پول جداگانه داشته باشید، بین آن‌ها پول منتقل کنید و موجودی هرکدام را با بانک تطبیق دهید."
      >
        <div className="g4" style={{ marginBottom: 16 }}>
          <article className="card sc" style={{ ["--c" as string]: "#2563EB" }}>
            <span className="ic">
              <WalletIcon />
            </span>
            <small>موجودی نقدی کل</small>
            <b>{formatMoney(overview.totalCash, currency as Currency)}</b>
            <em>{unit}</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#14B8A6" }}>
            <span className="ic">
              <NamedIcon name="PiggyBank" />
            </span>
            <small>بانکی و پس‌انداز</small>
            <b>{formatMoney(overview.totalBank + overview.totalSavings, currency as Currency)}</b>
            <em>{unit}</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#6D5EF0" }}>
            <span className="ic">
              <NamedIcon name="TrendingUp" />
            </span>
            <small>سرمایه‌گذاری</small>
            <b>{formatMoney(overview.totalInvestments, currency as Currency)}</b>
            <em>{unit} • دارایی مجزا</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#F05270" }}>
            <span className="ic">
              <NamedIcon name="CreditCard" />
            </span>
            <small>بدهی کارت اعتباری</small>
            <b>{formatMoney(overview.totalLiabilities, currency as Currency)}</b>
            <em>{unit} • daxil نشده در نقد</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#2563EB" }}>
            <span className="ic">
              <NamedIcon name="ShieldCheck" />
            </span>
            <small>دارایی کل</small>
            <b>{formatMoney(overview.totalAssets, currency as Currency)}</b>
            <em>{unit}</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#78839B" }}>
            <span className="ic">
              <NamedIcon name="Users" />
            </span>
            <small>فعاله / بایگانی‌شده</small>
            <b>
              {fa(overview.activeCount)} / {fa(overview.archivedCount)}
            </b>
            <em>کیف پول</em>
          </article>
        </div>

        <details className="card pro-fold" style={{ marginBottom: 16, display: "grid" }}>
          <summary>
            <Plus size={16} />
            کیف پول جدید
          </summary>
          <div className="pro-fold-body" style={{ display: "contents" }}>
            <form action={handleCreate} className="grid-fill">
              <div style={{ gridColumn: "1 / -1" }}>
                <label className="fld">
                  <span>نام کیف پول</span>
                  <input
                    name="name"
                    required
                    minLength={2}
                    maxLength={60}
                  />
                </label>
              </div>
              <div style={{ gridColumn: "span 2" }}>
                <label className="fld">
                  <span>نوع</span>
                  <select name="type" defaultValue="CASH">
                    {[
                      "BANK",
                      "CASH",
                      "SAVINGS",
                      "EMERGENCY",
                      "BUSINESS",
                      "INVESTMENT",
                      "CREDIT_CARD",
                      "DIGITAL",
                      "OTHER",
                      "CUSTOM",
                    ].map((t) => {
                      const m = walletMeta(t);
                      return (
                        <option key={t} value={t}>
                          {m.label}
                        </option>
                      );
                    })}
                  </select>
                </label>
              </div>
              <div style={{ gridColumn: "span 2" }}>
                <label className="fld">
                  <span>موجودی افتتاحیه (تومان)</span>
                  <input
                    name="initialBalance"
                    type="number"
                    min="0"
                    defaultValue="0"
                  />
                </label>
              </div>
              <div style={{ gridColumn: "1 / -1" }}>
                <label className="fld">
                  <span>توضیحات (اختیاری)</span>
                  <input name="description" />
                </label>
              </div>
              <div style={{ gridColumn: "1 / -1", display: "flex", gap: 8, marginTop: 8 }}>
                <button className="btn" type="submit">
                  ساخت کیف پول
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => setOpenForm(false)}
                >
                  لغو
                </button>
              </div>
            </form>
          </div>
        </details>

        {overview.wallets.length === 0 ? (
          <div className="card flat">
            <EmptyState
              icon="Wallet"
              title="کیف پولی برای پیگیری موجودی ندارید"
              description="با ساخت اولین کیف پول، تراکنش‌های نقدی را به حساب یا کیف پول مشخص متصل کنید و موجودی هر حساب را جداگانه ببینید."
            />
          </div>
        ) : (
          <>
            {entitlements.walletGroups && overview.groups.length > 0 ? (
              <>
                <h3 style={{ margin: "0 16px 8px" }}>گروه‌بندی</h3>
                <div className="grid-fill" style={{ marginBottom: 16 }}>
                  {overview.groups.map((group) => {
                    const groupWallets = overview.wallets.filter(
                      (w) => w.groupId === group.id,
                    );
                    return (
                      <Link
                        key={group.id}
                        className="card"
                        href={`/wallets?group=${group.id}`}
                        style={{ display: "block" }}
                      >
                        <div className="spread" style={{ padding: "12px 16px" }}>
                          <span className="ic" style={{ ["--c" as string]: group.color ?? "#78839B" }}>
                            <NamedIcon name={group.icon ?? "Wallet"} />
                          </span>
                          <span className="pill g">{group.walletCount}</span>
                        </div>
                        <h3 style={{ margin: "12px 16px 0" }}>{group.name}</h3>
                        <b className="big" style={{ display: "block", margin: "0 16px 8px" }}>
                          {formatMoney(
                            groupWallets.reduce((s, w) => s + w.balance, 0),
                            currency as Currency,
                          )}
                        </b>
                        <small className="muted" style={{ margin: "0 16px" }}>
                          {fa(group.walletCount)} کیف پول
                        </small>
                      </Link>
                    );
                  })}
                </div>
              </>
            ) : null}

            <h3 style={{ margin: "0 16px 8px" }}>کیف پول‌ها</h3>
            <div className="grid-fill">
              {overview.wallets.map((wallet) => (
                <WalletCard
                  key={wallet.id}
                  wallet={wallet}
                  currency={currency as Currency}
                  onChange={() => {
                    // data refetch handled by revalidation
                  }}
                />
              ))}
            </div>
          </>
        )}
      </ProGate>
    </div>
  );
}
