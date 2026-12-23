import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowLeftRight, Pencil, Scale } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { getWalletDetail, getWalletOptions } from "@/lib/pro-data";
import {
  RECONCILIATION_STATUS_LABELS,
  transactionKindLabel,
  walletDisplayMeta,
} from "@/lib/pro-constants";
import { fa, formatJalali } from "@/lib/format";
import { currencyLabel, formatMoney } from "@/lib/currency";
import { PageHeader } from "@/components/ui/PageHeader";
import { NamedIcon } from "@/components/ui/Icon";
import { ProGate } from "@/components/pro/ProGate";
import { WalletForm } from "@/components/pro/WalletForm";
import { WalletTransferForm } from "@/components/pro/WalletTransferForm";
import { WalletLifecycleButton } from "@/components/pro/WalletLifecycleButton";
import { PrimaryWalletButton } from "@/components/pro/PrimaryWalletButton";
import { WalletQuickTransactionButton } from "@/components/pro/WalletQuickTransactionButton";
import { WalletTransfersList } from "@/components/pro/WalletTransfersList";

export const metadata: Metadata = {
  title: "جزئیات کیف پول",
};

export default async function WalletDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { user, preferences } = await requireUser();
  const { entitlements } = await getEntitlements(user.id, user.role);
  const [detail, wallets] = await Promise.all([
    getWalletDetail(user.id, id),
    getWalletOptions(user.id),
  ]);
  if (!detail?.wallet) notFound();

  const {
    wallet,
    stats,
    transactions,
    totalTransactions,
    outgoingTransfers,
    incomingTransfers,
    reconciliations,
    categories,
  } = detail;
  const meta = walletDisplayMeta(
    wallet.type,
    wallet.customType,
    wallet.icon,
    wallet.color,
  );
  const currency = preferences.currency;
  const unit = currencyLabel(currency);
  const archived = Boolean(wallet.archivedAt);
  const activeWallets = wallets.filter((item) => item.id !== wallet.id);
  const transfers = [
    ...outgoingTransfers.map((transfer) => ({ ...transfer, direction: "OUT" as const })),
    ...incomingTransfers.map((transfer) => ({ ...transfer, direction: "IN" as const })),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return (
    <div>
      <PageHeader
        title={wallet.name}
        subtitle={`${meta.label}${wallet.groupName ? ` • ${wallet.groupName}` : ""} • ${unit}`}
        actions={
          <div className="budget-page-actions">
            <Link className="btn ghost sm" href="/wallets">
              <ArrowLeft size={15} />
              بازگشت
            </Link>
            {!archived ? (
              <>
                {!wallet.isPrimary ? <PrimaryWalletButton id={wallet.id} /> : null}
                <WalletQuickTransactionButton walletId={wallet.id} />
                <Link
                  className="btn ghost sm"
                  href={`/reconciliation?wallet=${wallet.id}`}
                  title="تطبیق و اصلاح موجودی این کیف پول"
                >
                  <Scale size={15} />
                  تطبیق موجودی
                </Link>
              </>
            ) : null}
            <WalletLifecycleButton
              id={wallet.id}
              name={wallet.name}
              archived={archived}
              canDelete={wallet.canDelete}
            />
          </div>
        }
      />

      <ProGate
        enabled={entitlements.multipleWallets}
        title="مدیریت کیف پول فقط با اشتراک حرفه‌ای است"
        description="برای دیدن تراکنش‌ها و انتقال بین کیف پول‌ها به اشتراک حرفه‌ای نیاز دارید."
      >
        <section
          className={`wal-dhero${archived ? " archived" : ""}`}
          style={{ ["--wc" as string]: meta.color }}
        >
          <div className="wal-dhero-head">
            <span className="wal-card-ic">
              <NamedIcon name={wallet.icon ?? meta.icon} />
            </span>
            <div className="wal-dhero-title">
              <small>{meta.label}</small>
              <b>{wallet.name}</b>
              <div className="wal-card-meta">
                {wallet.isPrimary && !archived ? <span className="pill p">اصلی</span> : null}
                {archived ? <span className="pill n">بایگانی‌شده</span> : null}
                {wallet.isHidden && !archived ? <span className="pill n">مخفی</span> : null}
                {wallet.accountNumber ? (
                  <span className="pill n" dir="ltr">
                    {wallet.accountNumber}
                  </span>
                ) : null}
              </div>
            </div>
            <div className="wal-dhero-balance">
              <small>موجودی محاسبه‌شده</small>
              <b className={wallet.balance < 0 ? "neg" : undefined}>
                {formatMoney(wallet.balance, currency)}
                <em>{unit}</em>
              </b>
              {wallet.outstanding > 0 ? (
                <span className="wal-card-debt">
                  بدهی کارت اعتباری: {formatMoney(wallet.outstanding, currency)}
                </span>
              ) : null}
            </div>
          </div>
          {wallet.description ? <p className="wal-dhero-desc">{wallet.description}</p> : null}
          <div className="wal-dhero-stats">
            <div>
              <small>موجودی افتتاحیه</small>
              <b>{formatMoney(stats.opening, currency)}</b>
            </div>
            <div>
              <small>درآمد ثبت‌شده</small>
              <b className="pos">{formatMoney(stats.income, currency)}</b>
            </div>
            <div>
              <small>هزینه ثبت‌شده</small>
              <b className="neg">{formatMoney(stats.expenses, currency)}</b>
            </div>
            <div>
              <small>انتقال ورودی / خروجی</small>
              <b>
                <span className="pos">+{formatMoney(stats.transfersIn, currency)}</span>
                {" / "}
                <span className="neg">−{formatMoney(stats.transfersOut, currency)}</span>
              </b>
            </div>
            <div>
              <small>تغییر خالص موجودی</small>
              <b className={stats.netCashFlow < 0 ? "neg" : stats.netCashFlow > 0 ? "pos" : undefined}>
                {stats.netCashFlow > 0 ? "+" : stats.netCashFlow < 0 ? "−" : ""}
                {formatMoney(Math.abs(stats.netCashFlow), currency)}
              </b>
            </div>
          </div>
        </section>

        {archived ? (
          <div className="alert" style={{ marginBottom: 16 }}>
            <span>
              این کیف پول بایگانی شده است؛ سابقه آن قابل مشاهده است ولی تراکنش یا انتقال
              جدید برای آن ثبت نمی‌شود.
            </span>
          </div>
        ) : null}

        <div className="wal-dgrid">
          <section className="card" id="wallet-transfer">
            <div className="ch-h">
              <h3>
                <ArrowLeftRight size={16} />
                انتقال بین حساب‌های خودم
              </h3>
            </div>
            {archived ? (
              <p className="muted" style={{ fontSize: 12.5 }}>
                کیف پول بایگانی‌شده نمی‌تواند مبدأ یا مقصد انتقال باشد.
              </p>
            ) : activeWallets.length === 0 ? (
              <div className="alert">
                <span>
                  برای انتقال، به یک کیف پول فعال دیگر نیاز دارید.{" "}
                  <Link className="lnk" href="/wallets">
                    ساخت کیف پول جدید
                  </Link>
                </span>
              </div>
            ) : (
              <>
                <p className="wal-dgrid-hint">
                  از این حساب به حساب‌های دیگر خودتان پول منتقل کنید. انتقال درآمد یا
                  هزینه نیست و فقط موجودی دو حساب را تغییر می‌دهد.
                </p>
                <WalletTransferForm
                  wallets={wallets.map((item) => ({
                    id: item.id,
                    name:
                      item.id === wallet.id ? `${item.name} (این حساب)` : item.name,
                    balance: item.balance,
                  }))}
                  defaultFrom={wallet.id}
                  currency={currency}
                />
              </>
            )}
          </section>

          <section className="card">
            <div className="ch-h">
              <h3>
                <Pencil size={15} />
                ویرایش کیف پول
              </h3>
            </div>
            {archived ? (
              <p className="muted" style={{ fontSize: 12.5 }}>
                این کیف پول بایگانی شده و قابل ویرایش نیست.
              </p>
            ) : (
              <WalletForm
                initial={{
                  id: wallet.id,
                  name: wallet.name,
                  type: wallet.type,
                  customType: wallet.customType,
                  icon: wallet.icon,
                  color: wallet.color,
                  currency: wallet.currency,
                  initialBalance: wallet.initialBalance,
                  description: wallet.description,
                  accountNumber: wallet.accountNumber,
                  groupId: wallet.groupId,
                  isPrimary: wallet.isPrimary,
                  isHidden: wallet.isHidden,
                  allowNegative: wallet.allowNegative,
                  creditLimit: wallet.creditLimit,
                  sortOrder: wallet.sortOrder,
                  archivedAt: wallet.archivedAt,
                }}
                currency={currency}
              />
            )}
          </section>
        </div>

        <div className="wal-dbottom">
          <section className="card flat" style={{ padding: 0, overflow: "hidden" }}>
            <div className="ch-h" style={{ padding: "16px 16px 0" }}>
              <h3>آخرین تراکنش‌ها</h3>
              <small className="muted">{fa(totalTransactions)} تراکنش</small>
            </div>
            {transactions.length === 0 ? (
              <div className="empty" style={{ padding: 24 }}>
                تراکنشی به این کیف پول متصل نشده است.
              </div>
            ) : (
              <div className="tw">
                <table>
                  <thead>
                    <tr>
                      <th>عنوان</th>
                      <th>تاریخ</th>
                      <th>دسته‌بندی</th>
                      <th>مبلغ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {transactions.slice(0, 30).map((transaction) => (
                      <tr key={transaction.id}>
                        <td>
                          <b>{transaction.title}</b>
                          <small style={{ display: "block" }} className="muted">
                            {transactionKindLabel(transaction.kind)}
                            {transaction.verifiedAt ? " • تأییدشده" : ""}
                          </small>
                        </td>
                        <td>
                          <span className="muted">
                            {formatJalali(new Date(transaction.date))}
                          </span>
                        </td>
                        <td>
                          <span className="wal-cat">
                            <i style={{ background: transaction.categoryColor }} />
                            {transaction.categoryLabel}
                          </span>
                        </td>
                        <td>
                          <b
                            className={
                              transaction.affectsCash
                                ? transaction.type === "INCOME"
                                  ? "pos"
                                  : "neg"
                                : "muted"
                            }
                          >
                            {transaction.affectsCash
                              ? `${transaction.type === "INCOME" ? "+" : "−"}${formatMoney(
                                  transaction.amount,
                                  currency,
                                )}`
                              : formatMoney(transaction.amount, currency)}
                          </b>
                          {!transaction.affectsCash ? (
                            <small style={{ display: "block" }} className="muted">
                              بدون اثر نقدی
                            </small>
                          ) : !transaction.affectsReports ? (
                            <small style={{ display: "block" }} className="muted">
                              بدون اثر در گزارش
                            </small>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="wal-dside">
            <section className="card">
              <div className="ch-h">
                <h3>انتقال‌های اخیر</h3>
                {!archived && activeWallets.length > 0 ? (
                  <Link className="lnk" href="#wallet-transfer">
                    انتقال جدید
                  </Link>
                ) : null}
              </div>
              <WalletTransfersList transfers={transfers} currency={currency} />
            </section>

            {categories.length > 0 ? (
              <section className="card">
                <div className="ch-h">
                  <h3>هزینه‌ها به تفکیک دسته</h3>
                </div>
                <ul className="wal-cats">
                  {categories.slice(0, 6).map((item) => (
                    <li key={item.key}>
                      <span className="wal-cat">
                        <i style={{ background: item.color }} />
                        {item.label}
                      </span>
                      <span className="wal-cat-bar">
                        <i
                          style={{
                            width: `${Math.max(2, Math.min(100, item.percent))}%`,
                            background: item.color,
                          }}
                        />
                      </span>
                      <b>{formatMoney(item.amount, currency)}</b>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section className="card">
              <div className="ch-h">
                <h3>تطبیق‌های اخیر</h3>
                {!archived ? (
                  <Link
                    className="lnk"
                    href={`/reconciliation?wallet=${wallet.id}`}
                  >
                    تطبیق جدید
                  </Link>
                ) : null}
              </div>
              {reconciliations.length === 0 ? (
                <p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>
                  تطبیقی ثبت نشده است.
                </p>
              ) : (
                <ul className="list" style={{ marginTop: 10 }}>
                  {reconciliations.map((row) => (
                    <li className="row" key={row.id}>
                      <div>
                        <b>
                          {RECONCILIATION_STATUS_LABELS[
                            row.status as keyof typeof RECONCILIATION_STATUS_LABELS
                          ] ?? row.status}
                        </b>
                        <small>
                          {formatJalali(new Date(row.reconciliationDate))}
                          {row.documentNumber ? ` • ${row.documentNumber}` : " • پیش‌نویس"}
                        </small>
                      </div>
                      <b className={row.difference === 0 ? "pos" : "neg"}>
                        {row.difference > 0 ? "+" : row.difference < 0 ? "−" : ""}
                        {formatMoney(Math.abs(row.difference), currency)}
                      </b>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      </ProGate>
    </div>
  );
}
