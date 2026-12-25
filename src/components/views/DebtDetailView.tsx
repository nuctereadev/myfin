"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useAdapterQuery } from "@/lib/local/use-local-query";
import { getLocalClientStore } from "@/lib/local/client-store";
import type { DebtDetail, WalletOptionDto } from "@/lib/types";
import type { Entitlements } from "@/lib/plan-defs";
import {
  DEBT_STATUS_LABELS,
  DEBT_STATUS_PILL,
  DEBT_TYPE_LABELS,
} from "@/lib/pro-constants";
import { formatJalali } from "@/lib/format";
import { currencyLabel, formatMoney, type Currency } from "@/lib/currency";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { NamedIcon } from "@/components/ui/Icon";
import { ProGate } from "@/components/pro/ProGate";
import { DebtForm } from "@/components/pro/DebtForm";
import { DebtSettlementForm } from "@/components/pro/DebtSettlementForm";
import {
  CancelDebtButton,
  ReverseDebtPaymentButton,
} from "@/components/pro/DebtActions";

export function DebtDetailView({
  debtId: propDebtId,
  initialDetail,
  initialWallets,
  initialEntitlements,
  initialFeatures,
  initialCurrency,
}: {
  debtId?: string;
  initialDetail?: DebtDetail;
  initialWallets?: WalletOptionDto[];
  initialEntitlements?: Entitlements;
  initialFeatures?: Record<string, boolean>;
  initialCurrency?: Currency;
} = {}) {
  const searchParams = useSearchParams();
  const debtId = propDebtId ?? searchParams.get("id") ?? "";

  const { data: state, error, loading } = useAdapterQuery(
    initialDetail &&
      initialWallets &&
      initialEntitlements &&
      initialFeatures &&
      initialCurrency
      ? {
          detail: initialDetail as DebtDetail | null,
          wallets: initialWallets,
          entitlements: initialEntitlements,
          features: initialFeatures,
          currency: initialCurrency,
        }
      : undefined,
    async () => {
      const store = await getLocalClientStore();
      if (!debtId) {
        const [entitlements, featurePrefs, settings] = await Promise.all([
          store.getEntitlements(),
          store.settings.getFeaturePreferences(),
          store.settings.getSettings(),
        ]);
        return {
          detail: null,
          wallets: [] as WalletOptionDto[],
          entitlements,
          features: featurePrefs.enabled as Record<string, boolean>,
          currency: settings.currency,
        };
      }
      const [detail, wallets, entitlements, featurePrefs, settings] =
        await Promise.all([
          store.debts.getDetail(debtId),
          store.wallets.getOptions(),
          store.getEntitlements(),
          store.settings.getFeaturePreferences(),
          store.settings.getSettings(),
        ]);
      return {
        detail: detail as DebtDetail | null,
        wallets: wallets as WalletOptionDto[],
        entitlements,
        features: featurePrefs.enabled as Record<string, boolean>,
        currency: settings.currency,
      };
    },
    [debtId],
  );

  if (error) {
    return (
      <div className="card flat" style={{ padding: 16 }}>
        <p className="muted">{error}</p>
      </div>
    );
  }
  if (loading || !state) return null;

  if (!state.detail) {
    return (
      <div className="card flat">
        <EmptyState
          icon="HandCoins"
          title="مورد بدهی یا طلب پیدا نشد"
          description="ممکن است این مورد حذف شده باشد یا شناسه آن معتبر نباشد."
          action={
            <Link className="btn" href="/debts">
              بازگشت به بدهی و طلب
            </Link>
          }
        />
      </div>
    );
  }

  const { detail, wallets, entitlements, features, currency } = state;
  const { debt, payments, linkedTransactions } = detail;
  const unit = currencyLabel(currency);
  const isPayable = debt.type === "PAYABLE";
  const canAccess = isPayable ? entitlements.debts : entitlements.receivables;
  const allowAttachment = features.documentArchive === true;
  const open = debt.status !== "PAID" && debt.status !== "CANCELLED";

  return (
    <div>
      <PageHeader
        title={debt.title}
        subtitle={`${DEBT_TYPE_LABELS[debt.type]} • ${debt.personName}`}
        actions={
          <div className="budget-page-actions">
            <Link className="btn ghost sm" href="/debts">
              <ArrowLeft size={15} />
              بازگشت
            </Link>
            {debt.status === "CANCELLED" ? null : (
              <CancelDebtButton
                id={debt.id}
                title={debt.title}
                disabled={debt.paidAmount > 0}
              />
            )}
          </div>
        }
      />

      <ProGate
        enabled={canAccess}
        title="جزئیات این مورد فقط با اشتراک حرفه‌ای است"
        description="مدیریت بدهی و طلب، ثبت پرداخت و برگشت آن بخشی از MyFin Pro است."
      >
        <div className="g3" style={{ marginBottom: 16 }}>
          <article className="card sc" style={{ ["--c" as string]: "#2563EB" }}>
            <span className="ic">
              <NamedIcon name="HandCoins" />
            </span>
            <small>مبلغ کل</small>
            <b>{formatMoney(debt.amount, currency)}</b>
            <em>{unit}</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#10B981" }}>
            <span className="ic">
              <NamedIcon name="CheckCircle2" />
            </span>
            <small>{isPayable ? "پرداخت‌شده" : "وصول‌شده"}</small>
            <b>{formatMoney(debt.paidAmount, currency)}</b>
            <em>{unit}</em>
          </article>
          <article className="card sc" style={{ ["--c" as string]: "#F59E0B" }}>
            <span className="ic">
              <NamedIcon name="ReceiptText" />
            </span>
            <small>باقی‌مانده</small>
            <b>{formatMoney(debt.remaining, currency)}</b>
            <em className={`pill ${DEBT_STATUS_PILL[debt.status]}`} style={{ marginTop: 4 }}>
              {DEBT_STATUS_LABELS[debt.status]}
            </em>
          </article>
        </div>

        <div className="g2">
          <section className="card">
            <div className="ch-h">
              <h3>{isPayable ? "ثبت پرداخت" : "ثبت وصول"}</h3>
            </div>
            {open ? (
              <DebtSettlementForm
                debt={{
                  id: debt.id,
                  type: debt.type,
                  title: debt.title,
                  remaining: debt.remaining,
                  walletId: debt.walletId,
                }}
                wallets={wallets}
                currency={currency}
              />
            ) : (
              <p className="muted" style={{ fontSize: 12.5 }}>
                این مورد بسته شده است و امکان ثبت پرداخت جدید ندارد.
              </p>
            )}
          </section>

          <section className="card">
            <div className="ch-h">
              <h3>اطلاعات</h3>
            </div>
            <div className="gm">
              <span>طرف حساب</span>
              <span>{debt.personName}</span>
            </div>
            <div className="gm">
              <span>تاریخ ثبت</span>
              <span>{formatJalali(debt.createdDate)}</span>
            </div>
            <div className="gm">
              <span>سررسید</span>
              <span>{debt.dueDate ? formatJalali(debt.dueDate) : "بدون سررسید"}</span>
            </div>
            <div className="gm">
              <span>کیف پول مرتبط</span>
              <span>{debt.walletName ?? "—"}</span>
            </div>
            {debt.description ? (
              <p className="muted" style={{ fontSize: 12.5, lineHeight: 2, marginTop: 8 }}>
                {debt.description}
              </p>
            ) : null}
            {allowAttachment && (debt.attachmentName || debt.attachmentUrl) ? (
              <div className="gm" style={{ marginTop: 8 }}>
                <span>پیوست</span>
                <span>
                  {debt.attachmentUrl ? (
                    <a
                      href={debt.attachmentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {debt.attachmentName || "مشاهده فایل"}
                    </a>
                  ) : (
                    debt.attachmentName
                  )}
                </span>
              </div>
            ) : null}
            {debt.status !== "CANCELLED" ? (
              <details
                className="pro-fold"
                style={{ marginTop: 12, border: "1px solid var(--b)" }}
              >
                <summary>ویرایش این مورد</summary>
                <div className="pro-fold-body">
                  <DebtForm
                    currency={currency}
                    wallets={wallets}
                    allowPayable={entitlements.debts}
                    allowReceivable={entitlements.receivables}
                    allowAttachment={allowAttachment}
                    initial={{
                      id: debt.id,
                      type: debt.type,
                      title: debt.title,
                      amount: debt.amount,
                      personName: debt.personName,
                      personType: debt.personType,
                      createdDate: debt.createdDate,
                      dueDate: debt.dueDate,
                      description: debt.description,
                      walletId: debt.walletId,
                      attachmentName: debt.attachmentName,
                      attachmentUrl: debt.attachmentUrl,
                    }}
                  />
                </div>
              </details>
            ) : null}
          </section>
        </div>

        <div className="charts" style={{ marginTop: 16, gridTemplateColumns: "1fr 1fr" }}>
          <section className="card flat" style={{ padding: 0, overflow: "hidden" }}>
            <div className="ch-h" style={{ padding: "16px 16px 0" }}>
              <h3>تاریخچه پرداخت و وصول</h3>
            </div>
            {payments.length === 0 ? (
              <div className="empty" style={{ padding: 24 }}>
                هنوز پرداخت یا وصولی ثبت نشده است.
              </div>
            ) : (
              <div className="tw">
                <table>
                  <thead>
                    <tr>
                      <th>تاریخ</th>
                      <th>مبلغ</th>
                      <th>کیف پول</th>
                      <th>وضعیت</th>
                      <th aria-label="عملیات" />
                    </tr>
                  </thead>
                  <tbody>
                    {payments.map((payment) => (
                      <tr key={payment.id}>
                        <td>{formatJalali(payment.date)}</td>
                        <td>{formatMoney(payment.amount, currency)}</td>
                        <td>{payment.walletName ?? "—"}</td>
                        <td>
                          <span className={`pill ${payment.reversedAt ? "n" : "g"}`}>
                            {payment.reversedAt ? "برگشت‌خورده" : "ثبت‌شده"}
                          </span>
                        </td>
                        <td>
                          {payment.reversedAt ? null : (
                            <ReverseDebtPaymentButton
                              paymentId={payment.id}
                              amount={payment.amount}
                              currency={currency}
                            />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card flat" style={{ padding: 0, overflow: "hidden" }}>
            <div className="ch-h" style={{ padding: "16px 16px 0" }}>
              <h3>تراکنش‌های مرتبط</h3>
            </div>
            {linkedTransactions.length === 0 ? (
              <div className="empty" style={{ padding: 24 }}>
                تراکنش سیستمی مرتبطی وجود ندارد.
              </div>
            ) : (
              <div className="tw">
                <table>
                  <thead>
                    <tr>
                      <th>عنوان</th>
                      <th>نوع</th>
                      <th>مبلغ</th>
                      <th>اثر نقدی</th>
                    </tr>
                  </thead>
                  <tbody>
                    {linkedTransactions.map((transaction) => (
                      <tr key={transaction.id}>
                        <td>
                          <b>{transaction.title}</b>
                          <small style={{ display: "block" }} className="muted">
                            {formatJalali(transaction.date)}
                          </small>
                        </td>
                        <td>
                          <span className="tag">{transaction.kind}</span>
                        </td>
                        <td>{formatMoney(transaction.amount, currency)}</td>
                        <td>
                          <span
                            className={`pill ${transaction.affectsCash ? "b" : "n"}`}
                          >
                            {transaction.affectsCash ? "دارد" : "ندارد"}
                          </span>
                          {transaction.deletedAt ? (
                            <small className="muted" style={{ display: "block" }}>
                              حذف نرم‌شده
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
        </div>
      </ProGate>
    </div>
  );
}
