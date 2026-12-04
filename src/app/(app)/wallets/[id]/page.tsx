import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Pencil, Scale } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { getWalletDetail, getWalletOptions } from "@/lib/pro-data";
import { walletMeta, walletDisplayMeta, RECONCILIATION_STATUS_LABELS } from "@/lib/pro-constants";
import { fa, formatJalali } from "@/lib/format";
import { currencyLabel, formatMoney } from "@/lib/currency";
import { PageHeader } from "@/components/ui/PageHeader";
import { NamedIcon } from "@/components/ui/Icon";
import { ProGate } from "@/components/pro/ProGate";
import { WalletForm } from "@/components/pro/WalletForm";
import { WalletTransferForm } from "@/components/pro/WalletTransferForm";
import { ArchiveWalletButton } from "@/components/pro/ArchiveWalletButton";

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

  const { wallet, stats, transactions, outgoingTransfers, incomingTransfers, reconciliations, series, categories, filters } = detail;
  const meta = walletDisplayMeta(
    wallet.type,
    wallet.customType,
    wallet.icon,
    wallet.color,
  );
  const currency = preferences.currency;
  const unit = currencyLabel(currency);

  return (
    <div>
      <PageHeader
        title={wallet.name}
        subtitle={`${meta.label} • ${unit}`}
        actions={
          <div className="budget-page-actions">
            <Link className="btn ghost sm" href="/wallets">
              <ArrowLeft size={15} />
              بازگشت
            </Link>
            {!wallet.archivedAt ? (
              <Link
                className="btn sm"
                href={`/reconciliation?wallet=${wallet.id}`}
                title="تطبیق و اصلاح موجودی این کیف پول"
              >
                <Scale size={15} />
                تطبیق و اصلاح موجودی
              </Link>
            ) : null}
            {!wallet.archivedAt ? (
              <ArchiveWalletButton id={wallet.id} name={wallet.name} />
            ) : null}
          </div>
        }
      />

      <ProGate
        enabled={entitlements.multipleWallets}
        title="مدیریت کیف پول فقط با اشتراک حرفه‌ای است"
        description="برای دیدن تراکنشها و انتقال بین کیف پولها به اشتراک حرفه‌ای نیاز دارید."
      >
        <div className="g3" style={{ marginBottom: 16 }}>
          <article className="card sc" style={{ ["--c" as string]: meta.color }}>
            <span className="ic">
              <NamedIcon name={wallet.icon ?? meta.icon} />
            </span>
            <small>موجودی محاسبه‌شده</small>
            <b>{formatMoney(wallet.balance, currency)}</b>
            <em>{unit}</em>
            {wallet.outstanding > 0 ? (
              <div style={{ fontSize: 11.5, color: "#F05270", marginTop: 4 }}>
                بدهی کارت اعتباری: {formatMoney(wallet.outstanding, currency)}
              </div>
            ) : null}
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#2563EB" }}>
            <span className="ic">
              <NamedIcon name="ArrowLeftRight" />
            </span>
            <small>تراکنش متصل</small>
            <b>{fa(wallet.transactionCount)}</b>
            <em>تراکنش فعال</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#14B8A6" }}>
            <span className="ic">
              <NamedIcon name="PiggyBank" />
            </span>
            <small>موجودی افتتاحیه</small>
            <b>{formatMoney(wallet.initialBalance, currency)}</b>
            <em>{unit}</em>
          </article>
        </div>

        <div className="g2">
          <section className="card">
            <div className="ch-h">
              <h3>ویرایش کیف پول</h3>
              <Pencil size={15} className="muted" />
            </div>
            {wallet.archivedAt ? (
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

          <section className="card">
            <div className="ch-h">
              <h3>انتقال بین کیف پولها</h3>
            </div>
            {wallet.archivedAt ? (
              <p className="muted" style={{ fontSize: 12.5 }}>
                کیف پول بایگانی شده نمی‌تواند مبدأ یا مقصد انتقال باشد.
              </p>
            ) : (
              <WalletTransferForm
                wallets={wallets.filter((w) => w.id !== wallet.id)}
                defaultFrom={wallet.id}
                currency={currency}
              />
            )}
          </section>
        </div>

        <div className="charts" style={{ marginTop: 16, gridTemplateColumns: "1.4fr 1fr" }}>
          <section className="card flat" style={{ padding: 0, overflow: "hidden" }}>
            <div className="ch-h" style={{ padding: "16px 16px 0" }}>
              <h3>آخرین تراکنشها</h3>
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
                      <th>نوع</th>
                      <th>مبلغ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {transactions.slice(0, 30).map((transaction) => (
                      <tr key={transaction.id}>
                        <td>
                          <b>{transaction.title}</b>
                        </td>
                        <td>
                          <span className="muted">{formatJalali(new Date(transaction.date))}</span>
                        </td>
                        <td>
                          <span className="tag">{transaction.kind}</span>
                        </td>
                        <td>
                          <b className={transaction.type === "INCOME" ? "pos" : "neg"}>
                            {transaction.type === "INCOME" ? "+" : "−"}
                            {formatMoney(transaction.amount, currency)}
                          </b>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div>
            <section className="card" style={{ marginBottom: 16 }}>
              <h3>انتقالها</h3>
              {outgoingTransfers.length === 0 && incomingTransfers.length === 0 ? (
                <p className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>
                  انتقالی ثبت نشده است.
                </p>
              ) : (
                <ul className="list" style={{ marginTop: 10 }}>
                  {outgoingTransfers.map((transfer) => (
                    <li className="row" key={transfer.id}>
                      <div>
                        <b>به {transfer.otherWalletName}</b>
                        <small>{formatJalali(new Date(transfer.date))}</small>
                        {transfer.reference ? (
                          <span className="muted" style={{ fontSize: 11, marginLeft: 6 }}>
                            [{transfer.reference}]
                          </span>
                        ) : null}
                        {transfer.cancelledAt ? (
                          <span className="muted" style={{ fontSize: 11, color: "#F05270", marginLeft: 6 }}>
                            (لغو شده)
                          </span>
                        ) : null}
                      </div>
                      <b className="neg">−{formatMoney(transfer.amount, currency)}</b>
                    </li>
                  ))}
                  {incomingTransfers.map((transfer) => (
                    <li className="row" key={transfer.id}>
                      <div>
                        <b>از {transfer.otherWalletName}</b>
                        <small>{formatJalali(new Date(transfer.date))}</small>
                        {transfer.cancelledAt ? (
                          <span className="muted" style={{ fontSize: 11, color: "#F05270", marginLeft: 6 }}>
                            (لغو شده)
                          </span>
                        ) : null}
                      </div>
                      <b className="pos">+{formatMoney(transfer.amount, currency)}</b>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="card">
              <h3>تطبیقهای اخیر</h3>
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
                          {formatJalali(new Date(row.createdAt))}
                          {row.documentNumber ? (
                            <span
                              style={{
                                fontFamily: "monospace",
                                fontSize: 11,
                                marginRight: 6,
                              }}
                            >
                              • {row.documentNumber}
                            </span>
                          ) : row.adjustedAmount === 0 ? (
                            <span style={{ marginRight: 6 }}>• پیش‌نویس</span>
                          ) : null}
                        </small>
                      </div>
                      <b className={Number(row.difference) === 0 ? "pos" : "neg"}>
                        {formatMoney(row.difference, currency)}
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
