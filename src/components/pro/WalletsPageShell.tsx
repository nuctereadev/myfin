/* eslint-disable */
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
import { getWalletOverview } from "@/lib/pro-data";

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
      bankProfile: {
        bankName: string | null;
        accountNumberMasked: string | null;
        iban: string | null;
      } | null;
      cardCount: number;
      cards: Array<{
        id: string;
        last4: string;
        isDefault: boolean;
        isArchived: boolean;
      }>;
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
  entitlements: {
    multipleWallets: boolean;
    walletGroups: boolean;
    bankAccounts: boolean;
    bankCards: boolean;
  };
  currency: string;
  unit: string;
  active: WalletsPageShellProps["overview"]["wallets"];
}

export function WalletsPageShell({
  userId,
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
  const [bankOverview, setBankOverview] = useState<
    Array<{
      walletId: string;
      bankName: string | null;
      accountNumberMasked: string | null;
      cardCount: number;
    }>
  >([]);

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
        toast("Successfully created", "success");
        router.refresh();
      } else {
        toast(result.error ?? "Error creating account", "error");
      }
    });
  }

  return (
    <div>
      <PageHeader
        title="حساب‌ها و کارت‌های بانکی"
        subtitle={
          overview.wallets.length === 0
            ? "حسابی موجود نیست"
            : `${fa(active.length)} حساب فعال${fa(
                overview.wallets.length - active.length,
              )} حساب بایگانی شده`
        }
        actions={
          <Link className="btn ghost" href="/reconciliation">
            گزارش‌ها
          </Link>
        }
      />

      <ProGate
        enabled={entitlements.multipleWallets}
        title="مدیریت حساب"
        description="برای مدیریت حساب‌ها و کارت‌ها به versão Pro نیاز دارید"
      >
        <div className="g4" style={{ marginBottom: 16 }}>
          <article className="card sc" style={{ ["--c" as string]: "#2563EB" }}>
            <span className="ic">
              <WalletIcon />
            </span>
            <small> cash wallets </small>
            <b>{formatMoney(overview.totalCash, currency as Currency)}</b>
            <em>{unit}</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#14B8A6" }}>
            <span className="ic">
              <NamedIcon name="Bank" />
            </span>
            <small> bank accounts </small>
            <b>{overview.wallets.filter((w) => w.type === "BANK").length}</b>
            <em>/ ${overview.wallets.length}</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#6D5EF0" }}>
            <span className="ic">
              <NamedIcon name="CreditCard" />
            </span>
            <small> active cards </small>
            <b>{bankOverview.reduce((sum, o) => sum + o.cardCount, 0)}</b>
            <em>/ cards</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#F05270" }}>
            <span className="ic">
              <NamedIcon name="ShieldCheck" />
            </span>
            <small>total assets</small>
            <b>{formatMoney(overview.totalAssets, currency as Currency)}</b>
            <em>{unit}</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#78839B" }}>
            <span className="ic">
              <NamedIcon name="Users" />
            </span>
            <small>active / archived</small>
            <b>
              {fa(overview.activeCount)} / {fa(overview.archivedCount)}
            </b>
            <em>حساب‌ها</em>
          </article>
        </div>

        <div className="g4" style={{ marginBottom: 16 }}>
          <ProGate
            enabled={entitlements.bankAccounts}
            title="حساب بانکی جدید"
            description="حساب بانکی را ثبت کنید"
          >
            <button
              className="btn primary w-full"
              onClick={() => setOpenForm(true)}
            >
              <Plus /> حساب بانکی جدید
            </button>
          </ProGate>

          {overview.wallets.length === 0 && (
            <EmptyState
              icon={<NamedIcon name="Bank" />}
              title="هنود حساب ندارید"
              description="اولین حساب بانکی خود را بسازید و شروع کنید"
            />
          )}
        </div>

        <div className="grid grid-cols-1 gap-4">
          {overview.wallets.map((wallet) => (
            <div key={wallet.id} className="card p4" style={{ ["--c" as string]: wallet.color ?? "#6B7280" }}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <NamedIcon name={wallet.icon ?? "Bank"} className="h-5 w-5" />
                  <div>
                    <h3 className="font-medium">{wallet.name}</h3>
                    {wallet.groupName && (
                      <span className="text-sm muted">
                        {wallet.groupName}
                      </span>
                    )}
                  </div>
                </div>

                {/* Bank profile info */}
                {wallet.type === "BANK" && wallet.bankProfile && (
                  <div className="text-xs muted" style={{ color: "#6B7280" }}>
                    {wallet.bankProfile.bankName && (
                      <span>{wallet.bankProfile.bankName}</span>
                    )}
                    {wallet.bankProfile.accountNumberMasked && (
                      <span className="ml-2">•••• {wallet.bankProfile.accountNumberMasked}</span>
                    )}
                    {wallet.bankProfile.iban && (
                      <span className="ml-2">IBAN: {wallet.bankProfile.iban}</span>
                    )}
                  </div>
                )}

                {/* Card count */}
                {wallet.cardCount > 0 && (
                  <div className="text-xs">
                    <NamedIcon name="CreditCard" className="h-3 w-3 mr-1" />
                    {wallet.cardCount} کارت
                  </div>
                )}

                {wallet.archivedAt ? (
                  <span className="text-xs ghost">بایگانی</span>
                ) : wallet.isPrimary && (
                  <span className="text-xs on">پیش‌فرض</span>
                )}
              </div>

              {/* Cards list under wallet */}
              {wallet.cardCount > 0 && (
                <div className="mt-3 pt-3 border-t" style={{ borderColor: "#E5E7EB" }}>
                  <span className="text-xs uppercase tracking-wider muted">
                    کارت‌ها
                  </span>
                  <div className="grid grid-cols-2 gap-2 mt-2">
                    {wallet.cards.map((card) => (
                      <button
                        key={card.id}
                        className={`pill ${card.isDefault ? "on" : ""} ${card.isArchived ? "ghost" : ""}`}
                        style={{ width: "48px", height: "24px", padding: "2px" }}
                        aria-label={
                          card.isArchived
                            ? "بایگانی شده"
                            : card.isDefault
                            ? "پیش‌فرض کارت"
                            : "کارت بانکی"
                        }
                      >
                        {card.last4}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <Link
                href={`/wallets/${wallet.id}`}
                className="mt-3 text-primary hover:underline"
                style={{ fontSize: "0.8rem" }}
              >
                جزئیات
              </Link>
            </div>
          ))}

          {/* Empty state when no wallets */}
          {overview.wallets.length === 0 && (
            <EmptyState
              icon={<NamedIcon name="Bank" />}
              title="حساب ایجاد نشده"
              description={
                <>
                  <p>اولین حساب خود را با دکمه بالا ایجاد کنید</p>
                  <p>یا از طریق ورود به تنظیمات-import داده‌ها</p>
                </>
              }
            />
          )}
        </div>
      </ProGate>
    </div>
  );
}
