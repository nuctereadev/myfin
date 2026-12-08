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
        toast("┌⌐█î┘ü ┘╛┘ê┘ä ╪¿╪º ┘à┘ê┘ü┘é█î╪¬ ╪│╪º╪«╪¬┘ç ╪┤╪»", "success");
        // Refresh the server-rendered list so the new wallet appears without
        // a manual page reload.
        router.refresh();
      } else {
        toast(result.error ?? "╪«╪╖╪º ╪»╪▒ ╪│╪º╪«╪¬ ┌⌐█î┘ü ┘╛┘ê┘ä", "error");
      }
    });
  }

  return (
    <div>
      <PageHeader
        title="┌⌐█î┘ü ┘╛┘ê┘äΓÇî┘ç╪º"
        subtitle={
          overview.wallets.length === 0
            ? "┘ç┘å┘ê╪▓ ┌⌐█î┘ü ┘╛┘ê┘ä█î ╪½╪¿╪¬ ┘å┌⌐╪▒╪»┘çΓÇî╪º█î"
            : `${fa(active.length)} ┌⌐█î┘ü ┘╛┘ê┘ä ┘ü╪╣╪º┘ä ΓÇó ${fa(
                overview.wallets.length - active.length,
              )} ╪¿╪º█î┌»╪º┘å█î`
        }
        actions={
          <Link className="btn ghost" href="/reconciliation">
            ╪¬╪╖╪¿█î┘é ┘à┘ê╪¼┘ê╪»█î
          </Link>
        }
      />

      <ProGate
        enabled={entitlements.multipleWallets}
        title="┌å┘å╪» ┌⌐█î┘ü ┘╛┘ê┘ä ┘ü┘é╪╖ ╪¿╪º ╪º╪┤╪¬╪▒╪º┌⌐ ╪¡╪▒┘ü┘çΓÇî╪º█î ╪º╪│╪¬"
        description="╪¿╪º ╪º╪▒╪¬┘é╪º ╪¿┘ç MyFin Pro ┘à█îΓÇî╪¬┘ê╪º┘å█î╪» ┌å┘å╪» ╪¡╪│╪º╪¿ ┘ê ┌⌐█î┘ü ┘╛┘ê┘ä ╪¼╪»╪º┌»╪º┘å┘ç ╪»╪º╪┤╪¬┘ç ╪¿╪º╪┤█î╪»╪î ╪¿█î┘å ╪ó┘åΓÇî┘ç╪º ┘╛┘ê┘ä ┘à┘å╪¬┘é┘ä ┌⌐┘å█î╪» ┘ê ┘à┘ê╪¼┘ê╪»█î ┘ç╪▒┌⌐╪»╪º┘à ╪▒╪º ╪¿╪º ╪¿╪º┘å┌⌐ ╪¬╪╖╪¿█î┘é ╪»┘ç█î╪»."
      >
        <div className="g4" style={{ marginBottom: 16 }}>
          <article className="card sc" style={{ ["--c" as string]: "#2563EB" }}>
            <span className="ic">
              <WalletIcon />
            </span>
            <small>┘à┘ê╪¼┘ê╪»█î ┘å┘é╪»█î ┌⌐┘ä</small>
            <b>{formatMoney(overview.totalCash, currency as Currency)}</b>
            <em>{unit}</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#14B8A6" }}>
            <span className="ic">
              <NamedIcon name="PiggyBank" />
            </span>
            <small>╪¿╪º┘å┌⌐█î ┘ê ┘╛╪│ΓÇî╪º┘å╪»╪º╪▓</small>
            <b>{formatMoney(overview.totalBank + overview.totalSavings, currency as Currency)}</b>
            <em>{unit}</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#6D5EF0" }}>
            <span className="ic">
              <NamedIcon name="TrendingUp" />
            </span>
            <small>╪│╪▒┘à╪º█î┘çΓÇî┌»╪░╪º╪▒█î</small>
            <b>{formatMoney(overview.totalInvestments, currency as Currency)}</b>
            <em>{unit} ΓÇó ╪»╪º╪▒╪º█î█î ┘à╪¼╪▓╪º</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#F05270" }}>
            <span className="ic">
              <NamedIcon name="CreditCard" />
            </span>
            <small>╪¿╪»┘ç█î ┌⌐╪º╪▒╪¬ ╪º╪╣╪¬╪¿╪º╪▒█î</small>
            <b>{formatMoney(overview.totalLiabilities, currency as Currency)}</b>
            <em>{unit} ΓÇó daxil ┘å╪┤╪»┘ç ╪»╪▒ ┘å┘é╪»</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#2563EB" }}>
            <span className="ic">
              <NamedIcon name="ShieldCheck" />
            </span>
            <small>╪»╪º╪▒╪º█î█î ┌⌐┘ä</small>
            <b>{formatMoney(overview.totalAssets, currency as Currency)}</b>
            <em>{unit}</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#78839B" }}>
            <span className="ic">
              <NamedIcon name="Users" />
            </span>
            <small>┘ü╪╣╪º┘ä┘ç / ╪¿╪º█î┌»╪º┘å█îΓÇî╪┤╪»┘ç</small>
            <b>
              {fa(overview.activeCount)} / {fa(overview.archivedCount)}
            </b>
            <em>┌⌐█î┘ü ┘╛┘ê┘ä</em>
          </article>
        </div>

        <details className="card pro-fold" style={{ marginBottom: 16, display: "grid" }}>
          <summary>
            <Plus size={16} />
            ┌⌐█î┘ü ┘╛┘ê┘ä ╪¼╪»█î╪»
          </summary>
          <div className="pro-fold-body" style={{ display: "contents" }}>
            <form action={handleCreate} className="grid-fill">
              <div style={{ gridColumn: "1 / -1" }}>
                <label className="fld">
                  <span>┘å╪º┘à ┌⌐█î┘ü ┘╛┘ê┘ä</span>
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
                  <span>┘å┘ê╪╣</span>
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
                  <span>┘à┘ê╪¼┘ê╪»█î ╪º┘ü╪¬╪¬╪º╪¡█î┘ç (╪¬┘ê┘à╪º┘å)</span>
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
                  <span>╪¬┘ê╪╢█î╪¡╪º╪¬ (╪º╪«╪¬█î╪º╪▒█î)</span>
                  <input name="description" />
                </label>
              </div>
              <div style={{ gridColumn: "1 / -1", display: "flex", gap: 8, marginTop: 8 }}>
                <button className="btn" type="submit">
                  ╪│╪º╪«╪¬ ┌⌐█î┘ü ┘╛┘ê┘ä
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => setOpenForm(false)}
                >
                  ┘ä╪║┘ê
                </button>
              </div>
            </form>
          </div>
        </details>

        {overview.wallets.length === 0 ? (
          <div className="card flat">
            <EmptyState
              icon="Wallet"
              title="┌⌐█î┘ü ┘╛┘ê┘ä█î ╪¿╪▒╪º█î ┘╛█î┌»█î╪▒█î ┘à┘ê╪¼┘ê╪»█î ┘å╪»╪º╪▒█î╪»"
              description="╪¿╪º ╪│╪º╪«╪¬ ╪º┘ê┘ä█î┘å ┌⌐█î┘ü ┘╛┘ê┘ä╪î ╪¬╪▒╪º┌⌐┘å╪┤ΓÇî┘ç╪º█î ┘å┘é╪»█î ╪▒╪º ╪¿┘ç ╪¡╪│╪º╪¿ █î╪º ┌⌐█î┘ü ┘╛┘ê┘ä ┘à╪┤╪«╪╡ ┘à╪¬╪╡┘ä ┌⌐┘å█î╪» ┘ê ┘à┘ê╪¼┘ê╪»█î ┘ç╪▒ ╪¡╪│╪º╪¿ ╪▒╪º ╪¼╪»╪º┌»╪º┘å┘ç ╪¿╪¿█î┘å█î╪»."
            />
          </div>
        ) : (
          <>
            {entitlements.walletGroups && overview.groups.length > 0 ? (
              <>
                <h3 style={{ margin: "0 16px 8px" }}>┌»╪▒┘ê┘çΓÇî╪¿┘å╪»█î</h3>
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
                          {fa(group.walletCount)} ┌⌐█î┘ü ┘╛┘ê┘ä
                        </small>
                      </Link>
                    );
                  })}
                </div>
              </>
            ) : null}

            <h3 style={{ margin: "0 16px 8px" }}>┌⌐█î┘ü ┘╛┘ê┘äΓÇî┘ç╪º</h3>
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
