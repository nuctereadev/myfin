"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeftRight, Plus, Scale, X } from "lucide-react";
import type { WalletOverview } from "@/lib/types";
import { useDataAdapter } from "@/lib/adapter/context";
import type { Currency } from "@/lib/currency";
import { formatMoney } from "@/lib/currency";
import { fa } from "@/lib/format";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { NamedIcon } from "@/components/ui/Icon";
import { ProGate } from "@/components/pro/ProGate";
import { WalletForm } from "@/components/pro/WalletForm";
import { WalletCard } from "@/components/pro/WalletCard";
import { WalletTransferForm } from "@/components/pro/WalletTransferForm";
import { AdoptUnassignedCashButton } from "@/components/pro/AdoptUnassignedCashButton";
import { useToast } from "@/components/providers/ToastProvider";

interface WalletsPageShellProps {
  overview: WalletOverview;
  entitlements: { multipleWallets: boolean; walletGroups: boolean };
  currency: Currency;
  unit: string;
  groupFilter?: string | null;
}

export function WalletsPageShell({
  overview,
  entitlements,
  currency,
  unit,
  groupFilter = null,
}: WalletsPageShellProps) {
  const adapter = useDataAdapter();
  const { toast } = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const [transferFrom, setTransferFrom] = useState<string | null>(null);

  const activeWallets = overview.wallets.filter((wallet) => !wallet.archivedAt);
  const archivedWallets = overview.wallets.filter((wallet) => wallet.archivedAt);
  const activeGroup = groupFilter
    ? overview.groups.find((group) => group.id === groupFilter) ?? null
    : null;
  const shownWallets = activeGroup
    ? activeWallets.filter((wallet) => wallet.groupId === activeGroup.id)
    : activeWallets;
  const canTransfer = activeWallets.length >= 2;
  const modalOpen = createOpen || transferFrom !== null;

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setCreateOpen(false);
        setTransferFrom(null);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [modalOpen]);

  function openTransfer(walletId?: string) {
    if (!canTransfer) return;
    const primary = overview.primaryWalletId;
    const fallback = activeWallets[0]?.id ?? null;
    setTransferFrom(
      walletId ??
        (primary && activeWallets.some((wallet) => wallet.id === primary)
          ? primary
          : fallback),
    );
  }

  return (
    <div>
      <PageHeader
        title="کیف پول‌ها"
        subtitle={
          overview.wallets.length === 0
            ? "هنوز کیف پولی ثبت نکرده‌ای"
            : `${fa(activeWallets.length)} حساب فعال${
                archivedWallets.length > 0
                  ? ` • ${fa(archivedWallets.length)} بایگانی‌شده`
                  : ""
              }`
        }
        actions={
          <div className="budget-page-actions">
            <Link className="btn ghost sm" href="/reconciliation">
              <Scale size={15} />
              تطبیق موجودی
            </Link>
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => {
                if (!canTransfer) {
                  toast(
                    "برای انتقال، حداقل دو حساب فعال لازم است. اگر موجودی قدیمی بدون کیف پول داری، اول آن را به صندوق منتقل کن.",
                    "error",
                  );
                  return;
                }
                openTransfer();
              }}
              title={
                canTransfer
                  ? "انتقال پول بین حساب‌های خودتان"
                  : "برای انتقال، حداقل دو حساب فعال لازم است"
              }
            >
              <ArrowLeftRight size={15} />
              انتقال بین حساب‌ها
            </button>
            <button
              type="button"
              className="btn sm"
              onClick={() => setCreateOpen(true)}
            >
              <Plus size={15} />
              کیف پول جدید
            </button>
          </div>
        }
      />

      <ProGate
        enabled={entitlements.multipleWallets}
        title="چند کیف پول فقط با اشتراک حرفه‌ای است"
        description="با ارتقا به MyFin Pro می‌توانید چند حساب و کیف پول جداگانه داشته باشید، بین آن‌ها پول منتقل کنید و موجودی هرکدام را با بانک تطبیق دهید."
      >
        <section className="wal-hero">
          <div className="wal-hero-main">
            <small>دارایی کل حساب‌ها</small>
            <b>
              {formatMoney(overview.totalAssets, currency)}
              <em>{unit}</em>
            </b>
            <p>
              {fa(overview.activeCount)} حساب فعال
              {archivedWallets.length > 0
                ? ` • ${fa(archivedWallets.length)} بایگانی‌شده`
                : ""}
            </p>
          </div>
          <div className="wal-hero-stats">
            <div>
              <small>موجودی نقدی</small>
              <b>{formatMoney(overview.totalCash, currency)}</b>
            </div>
            <div>
              <small>سرمایه‌گذاری</small>
              <b>{formatMoney(overview.totalInvestments, currency)}</b>
            </div>
            <div>
              <small>بدهی کارت اعتباری</small>
              <b className={overview.totalLiabilities > 0 ? "neg" : undefined}>
                {formatMoney(overview.totalLiabilities, currency)}
              </b>
            </div>
          </div>
          {overview.unassignedCash !== 0 ? (
            <div className="wal-legacy">
              <p className="wal-hero-note">
                موجودی فعلی بدون کیف پول: {formatMoney(overview.unassignedCash, currency)} {unit}
                <br />
                با انتقال آن به کیف پول «صندوق»، سابقه‌ات حفظ می‌شود و صندوق حساب اصلی می‌شود.
              </p>
              <AdoptUnassignedCashButton />
            </div>
          ) : null}
        </section>

        {entitlements.walletGroups && overview.groups.length > 0 ? (
          <div className="wal-groups">
            <Link
              href="/wallets"
              className={`wal-group-chip${!activeGroup ? " on" : ""}`}
            >
              همه حساب‌ها
            </Link>
            {overview.groups.map((group) => (
              <Link
                key={group.id}
                href={`/wallets?group=${group.id}`}
                className={`wal-group-chip${activeGroup?.id === group.id ? " on" : ""}`}
                style={{ ["--gc" as string]: group.color ?? "#6D5EF0" }}
              >
                <NamedIcon name={group.icon ?? "Folder"} />
                {group.name}
                <span>{fa(group.walletCount)}</span>
              </Link>
            ))}
          </div>
        ) : null}

        {overview.wallets.length === 0 ? (
          <div className="card flat">
            <EmptyState
              icon="Wallet"
              title="کیف پولی برای پیگیری موجودی ندارید"
              description="با ساخت اولین کیف پول، تراکنش‌های نقدی را به حساب یا کیف پول مشخص متصل کنید و موجودی هر حساب را جداگانه ببینید."
              action={
                <button
                  type="button"
                  className="btn"
                  onClick={() => setCreateOpen(true)}
                >
                  <Plus size={16} />
                  ساخت اولین کیف پول
                </button>
              }
            />
          </div>
        ) : (
          <>
            <div className="wal-section-head">
              <h3>
                {activeGroup
                  ? `حساب‌های گروه «${activeGroup.name}»`
                  : "حساب‌ها و کیف پول‌ها"}
              </h3>
              {activeGroup ? (
                <Link className="lnk" href="/wallets">
                  نمایش همه حساب‌ها
                </Link>
              ) : null}
            </div>

            {shownWallets.length === 0 ? (
              <div className="card flat">
                <EmptyState
                  icon="Wallet"
                  title="حسابی در این گروه نیست"
                  description="حساب‌های دیگر را ببینید یا حساب جدیدی در این گروه بسازید."
                  action={
                    <Link className="btn ghost" href="/wallets">
                      نمایش همه حساب‌ها
                    </Link>
                  }
                />
              </div>
            ) : (
              <div className="wal-grid">
                {shownWallets.map((wallet) => (
                  <WalletCard
                    key={wallet.id}
                    wallet={wallet}
                    currency={currency}
                    onTransfer={canTransfer ? openTransfer : undefined}
                  />
                ))}
              </div>
            )}

            {archivedWallets.length > 0 && !activeGroup ? (
              <details className="wal-archived">
                <summary>
                  <span>
                    <NamedIcon name="Folder" />
                    حساب‌های بایگانی‌شده
                  </span>
                  <span className="pill n">{fa(archivedWallets.length)}</span>
                </summary>
                <div className="wal-grid">
                  {archivedWallets.map((wallet) => (
                    <WalletCard
                      key={wallet.id}
                      wallet={wallet}
                      currency={currency}
                    />
                  ))}
                </div>
              </details>
            ) : null}
          </>
        )}

        {createOpen ? (
          <div
            className="wmodal"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setCreateOpen(false);
            }}
          >
            <div
              className="wmodal-card"
              role="dialog"
              aria-modal="true"
              aria-label="کیف پول جدید"
            >
              <header className="wmodal-head">
                <h3>کیف پول جدید</h3>
                <button
                  type="button"
                  className="ib"
                  onClick={() => setCreateOpen(false)}
                  aria-label="بستن"
                >
                  <X />
                </button>
              </header>
              <WalletForm
                currency={currency}
                groups={overview.groups.map((group) => ({
                  id: group.id,
                  name: group.name,
                }))}
                onDone={() => {
                  setCreateOpen(false);
                  adapter.refresh();
                }}
              />
            </div>
          </div>
        ) : null}

        {transferFrom !== null ? (
          <div
            className="wmodal"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setTransferFrom(null);
            }}
          >
            <div
              className="wmodal-card"
              role="dialog"
              aria-modal="true"
              aria-label="انتقال بین حساب‌های خودم"
            >
              <header className="wmodal-head">
                <div>
                  <h3>انتقال بین حساب‌های خودم</h3>
                  <small>
                    پول از یک حساب شما به حساب دیگرتان می‌رود؛ درآمد یا هزینه نیست.
                  </small>
                </div>
                <button
                  type="button"
                  className="ib"
                  onClick={() => setTransferFrom(null)}
                  aria-label="بستن"
                >
                  <X />
                </button>
              </header>
              <WalletTransferForm
                key={transferFrom}
                wallets={activeWallets.map((wallet) => ({
                  id: wallet.id,
                  name: wallet.name,
                  balance: wallet.balance,
                }))}
                defaultFrom={transferFrom}
                currency={currency}
                onDone={() => {
                  setTransferFrom(null);
                  adapter.refresh();
                }}
              />
            </div>
          </div>
        ) : null}
      </ProGate>
    </div>
  );
}
