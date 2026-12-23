"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  CircleSlash,
  FileText,
  Pencil,
  Scale,
  Trash2,
  Undo2,
  Wrench,
} from "lucide-react";
import {
  adjustReconciliation,
  deleteReconciliationDraft,
  dismissReconciliation,
  recordReconciliation,
  reverseReconciliation,
  updateReconciliationDraft,
  verifyReconciliation,
  verifyTransaction,
} from "@/lib/pro-actions";
import type { ReconciliationData, ReconciliationRow } from "@/lib/pro-data";
import {
  RECONCILIATION_STATUS_LABELS,
  walletDisplayMeta,
} from "@/lib/pro-constants";
import { formatJalali, toISODateInput, todayInput } from "@/lib/format";
import { NamedIcon } from "@/components/ui/Icon";
import {
  currencyLabel,
  formatMoney,
  toDisplayInput,
  toStorageAmount,
  type Currency,
} from "@/lib/currency";
import {
  ADJUSTMENT_REASON_LABELS,
  ADJUSTMENT_REASON_VALUES,
  parseAmountInput,
  type ActionResult,
} from "@/lib/validations";
import { useModal } from "@/components/modals/ModalProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { AmountInput } from "@/components/ui/AmountInput";
import { JalaliDateInput } from "@/components/ui/JalaliDateInput";
import { FormAlert, amountLabel } from "@/components/forms/formUtils";

type AdjustOutcome = {
  documentNumber: string;
  newBalance: number;
  status: string;
  remaining: number;
};

export function ReconciliationPanel({
  data,
  currency,
}: {
  data: ReconciliationData;
  currency: Currency;
}) {
  const { open } = useModal();
  const { toast } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [actual, setActual] = useState("");
  const [note, setNote] = useState("");
  const [reconDate, setReconDate] = useState(() => todayInput());

  // Adjustment dialog state (reason + optional partial amount + acknowledgement).
  const [adjusting, setAdjusting] = useState<ReconciliationRow | null>(null);
  const [adjustReason, setAdjustReason] = useState<string>("");
  const [adjustAmount, setAdjustAmount] = useState("");
  const [ackLarge, setAckLarge] = useState(false);
  const [adjustError, setAdjustError] = useState<string | null>(null);
  const [adjustFieldErrors, setAdjustFieldErrors] = useState<Record<string, string>>({});
  // After a successful record, open the adjustment panel for the new row.
  const [autoAdjustId, setAutoAdjustId] = useState<string | null>(null);

  // Draft editing state.
  const [editing, setEditing] = useState<ReconciliationRow | null>(null);
  const [editActual, setEditActual] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editDate, setEditDate] = useState(() => todayInput());
  const [editReason, setEditReason] = useState<string>("");
  const [editError, setEditError] = useState<string | null>(null);

  // Shown once an adjustment is posted: document number + updated balance.
  const [outcome, setOutcome] = useState<AdjustOutcome | null>(null);

  useEffect(() => {
    if (!autoAdjustId) return;
    const row = data.history.find((item) => item.id === autoAdjustId);
    if (!row) return;
    setAdjusting(row);
    setAdjustReason("");
    setAdjustAmount("");
    setAdjustFieldErrors({});
    setAckLarge(false);
    setAdjustError(null);
    setAutoAdjustId(null);
  }, [autoAdjustId, data.history]);

  if (!data.selected) {
    return (
      <div className="card flat">
        <div className="empty-state">
          <span className="art">
            <Scale />
          </span>
          <b>کیف پولی برای تطبیق وجود ندارد</b>
          <p>ابتدا یک کیف پول بسازید تا بتوانید موجودی محاسبه‌شده را با بانک مقایسه کنید.</p>
          <Link className="btn" href="/wallets">
            ساخت کیف پول
          </Link>
        </div>
      </div>
    );
  }

  const selected = data.selected;
  const actualNumber =
    actual === "" ? null : toStorageAmount(parseAmountInput(actual), currency);
  const difference =
    actualNumber === null || !Number.isFinite(actualNumber)
      ? null
      : actualNumber - selected.balance;
  const previewLarge =
    difference !== null &&
    Math.abs(difference) >= 5_000_000 &&
    selected.balance !== 0 &&
    Math.abs(difference) * 10 >= Math.abs(selected.balance);

  function run(action: () => Promise<ActionResult>, message: string) {
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        toast(result.error, "error");
        return;
      }
      toast(message);
      router.refresh();
    });
  }

  function submitRecord(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});
    setOutcome(null);
    startTransition(async () => {
      const result = await recordReconciliation({
        walletId: selected.id,
        actualBalance:
          actual === "" ? 0 : toStorageAmount(parseAmountInput(actual), currency),
        reconciliationDate: reconDate,
        note,
      });
      if (!result.ok) {
        setError(result.error);
        setErrors(result.fieldErrors ?? {});
        return;
      }
      const payload = (result.data ?? {}) as { id?: string };
      toast("تطبیق موجودی ثبت شد");
      setActual("");
      setNote("");
      setReconDate(todayInput());
      if (payload.id) setAutoAdjustId(payload.id);
      router.refresh();
    });
  }

  function startAdjust(row: ReconciliationRow) {
    setAdjusting(row);
    setAdjustReason("");
    setAdjustAmount("");
    setAdjustFieldErrors({});
    setAckLarge(false);
    setAdjustError(null);
  }

  function submitAdjust(event: React.FormEvent) {
    event.preventDefault();
    if (!adjusting) return;
    setAdjustError(null);
    const fieldErrors: Record<string, string> = {};
    if (!adjustReason) fieldErrors.reason = "دلیل اصلاح را انتخاب کنید";
    let amountValue: number | undefined = undefined;
    if (adjustAmount !== "") {
      const raw = parseAmountInput(adjustAmount);
      const stored = toStorageAmount(raw, currency);
      if (!Number.isFinite(raw) || raw <= 0 || !Number.isInteger(stored) || stored <= 0) {
        fieldErrors.amount = "مبلغ اصلاح باید یک عدد صحیح مثبت باشد";
      } else {
        // The action expects the stored amount, not the display-currency input.
        amountValue = stored;
      }
    }
    setAdjustFieldErrors(fieldErrors);
    if (Object.keys(fieldErrors).length > 0) return;
    const row = adjusting;
    startTransition(async () => {
      const result = await adjustReconciliation({
        id: row.id,
        confirm: true,
        reason: adjustReason || undefined,
        amount: amountValue,
        acknowledgeLargeDifference: ackLarge,
      });
      if (!result.ok) {
        setAdjustError(result.error);
        setAdjustFieldErrors(result.fieldErrors ?? {});
        return;
      }
      const payload = (result.data ?? {}) as Partial<AdjustOutcome>;
      setOutcome({
        documentNumber: payload.documentNumber ?? "—",
        newBalance: payload.newBalance ?? 0,
        status: payload.status ?? "ADJUSTED",
        remaining: payload.remaining ?? 0,
      });
      setAdjusting(null);
      setAdjustAmount("");
      setAckLarge(false);
      toast("اصلاح موجودی ثبت شد");
      router.refresh();
    });
  }

  function startEdit(row: ReconciliationRow) {
    setEditing(row);
    setEditActual(toDisplayInput(row.actualBalance, currency));
    setEditNote(row.note ?? "");
    setEditDate(toISODateInput(new Date(row.reconciliationDate)));
    setEditReason(row.reason ?? "");
    setEditError(null);
  }

  function submitEdit(event: React.FormEvent) {
    event.preventDefault();
    if (!editing) return;
    setEditError(null);
    startTransition(async () => {
      const result = await updateReconciliationDraft({
        id: editing.id,
        actualBalance: toStorageAmount(parseAmountInput(editActual), currency),
        reconciliationDate: editDate,
        reason: editReason || undefined,
        note: editNote,
      });
      if (!result.ok) {
        setEditError(result.error);
        return;
      }
      setEditing(null);
      toast("پیش‌نویس سند ویرایش شد");
      router.refresh();
    });
  }

  function confirmAction(
    row: ReconciliationRow,
    kind: "dismiss" | "reverse" | "delete",
  ) {
    const reversing = kind === "reverse";
    const deleting = kind === "delete";
    open({
      kind: "delete",
      data: {
        title: reversing
          ? "برگشت اصلاح موجودی"
          : deleting
            ? "حذف پیش‌نویس سند"
            : "رد تطبیق موجودی",
        message: reversing
          ? `اصلاح ${formatMoney(Math.abs(row.adjustedAmount), currency)} برگشت داده شود؟ تراکنش اصلی حفظ می‌شود و یک تراکنش معکوس با اثر خالص صفر ثبت می‌گردد.`
          : deleting
            ? "این سند هنوز اصلاح نشده و پیش‌نویس است. حذف شود؟ این عمل در سابقه ممیزی ثبت می‌گردد."
            : "این تطبیق رد شود؟ هیچ تغییری در موجودی اعمال نمی‌شود و سابقه آن حفظ می‌گردد.",
        run: () =>
          reversing
            ? reverseReconciliation({ id: row.id, confirm: true })
            : deleting
              ? deleteReconciliationDraft(row.id)
              : dismissReconciliation(row.id),
      },
    });
  }

  return (
    <>
      <div className="rec-tabs" role="tablist" aria-label="انتخاب کیف پول">
        {data.wallets.map((wallet) => {
          const wm = walletDisplayMeta(
            wallet.type,
            wallet.customType,
            wallet.icon,
            wallet.color,
          );
          return (
            <Link
              key={wallet.id}
              href={`/reconciliation?wallet=${wallet.id}`}
              role="tab"
              aria-selected={wallet.id === selected.id}
              className={`rec-tab${wallet.id === selected.id ? " on" : ""}`}
              style={{ ["--wc" as string]: wm.color }}
            >
              <span className="rec-tab-ic">
                <NamedIcon name={wallet.icon ?? wm.icon} />
              </span>
              <span className="rec-tab-t">
                <b>{wallet.name}</b>
                <small>{formatMoney(wallet.balance, currency)}</small>
              </span>
            </Link>
          );
        })}
      </div>

      {outcome ? (
        <section
          className="card flat"
          style={{
            marginBottom: 16,
            padding: "16px",
            borderColor: "#10B981",
            borderWidth: 1,
          }}
        >
          <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
            <CheckCircle2
              style={{ color: "#10B981", flexShrink: 0, marginTop: 2 }}
              size={22}
            />
            <div style={{ flex: 1 }}>
              <b style={{ display: "block", marginBottom: 6 }}>
                اصلاح موجودی با موفقیت ثبت شد
              </b>
              <div className="row" style={{ gap: 18, flexWrap: "wrap" }}>
                <span>
                  <small className="muted">شماره سند: </small>
                  <b data-testid="adjust-doc-number">{outcome.documentNumber}</b>
                </span>
                <span>
                  <small className="muted">موجودی جدید: </small>
                  <b data-testid="adjust-new-balance">
                    {formatMoney(outcome.newBalance, currency)}
                  </b>
                </span>
                {outcome.remaining !== 0 ? (
                  <span>
                    <small className="muted">باقی‌مانده اصلاح: </small>
                    <b style={{ color: "#F59E0B" }}>
                      {formatMoney(Math.abs(outcome.remaining), currency)}
                    </b>
                  </span>
                ) : null}
              </div>
              <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
                این تراکنش فقط در کیف پول اثر نقدی دارد و در گزارش درآمد و هزینه
                محاسبه نمی‌شود. سند در مرکز اسناد حسابداری قابل مشاهده است.
              </p>
            </div>
          </div>
        </section>
      ) : null}

      <div className="g3" style={{ marginBottom: 16 }}>
        <article className="card sc" style={{ ["--c" as string]: "#2563EB" }}>
          <span className="ic">
            <Scale />
          </span>
          <small>موجودی محاسبه‌شده سیستم</small>
          <b>{formatMoney(selected.balance, currency)}</b>
          <em>بر اساس تراکنش‌ها و انتقال‌ها</em>
        </article>
        <article className="card sc" style={{ ["--c" as string]: "#14B8A6" }}>
          <span className="ic">
            <CheckCircle2 />
          </span>
          <small>موجودی واقعی واردشده</small>
          <b>{actualNumber === null ? "—" : formatMoney(actualNumber, currency)}</b>
          <em>{actualNumber === null ? "هنوز وارد نشده" : "پیش‌نمایش"}</em>
        </article>
        <article
          className="card sc"
          style={{
            ["--c" as string]:
              difference === null
                ? "#78839B"
                : difference === 0
                  ? "#10B981"
                  : "#F59E0B",
          }}
        >
          <span className="ic">
            <Wrench />
          </span>
          <small>اختلاف</small>
          <b>
            {difference === null
              ? "—"
              : `${difference > 0 ? "+" : difference < 0 ? "−" : ""}${formatMoney(
                  Math.abs(difference),
                  currency,
                )}`}
          </b>
          <em>بدون تغییر خودکار موجودی</em>
        </article>
      </div>

      <div className="g2" style={{ marginBottom: 16 }}>
        <section className="card">
          <h3>ثبت تطبیق جدید</h3>
          <p className="muted" style={{ fontSize: 12.5, lineHeight: 2, marginBottom: 10 }}>
            موجودی واقعی حساب را وارد کنید. ثبت تطبیق هیچ تغییری در موجودی ایجاد نمی‌کند؛
            اصلاح فقط پس از تأیید صریح شما و به‌صورت تراکنش جداگانه ثبت می‌شود.
          </p>
          <form className="wform" onSubmit={submitRecord} noValidate>
            <div className="wform-row">
              <Field
                label={`موجودی واقعی (${amountLabel(currency)})`}
                htmlFor="rec-actual"
                error={errors.actualBalance}
              >
                <AmountInput id="rec-actual" value={actual} onChange={setActual} />
              </Field>
              <Field label="تاریخ تطبیق" htmlFor="rec-date" error={errors.reconciliationDate}>
                <JalaliDateInput id="rec-date" value={reconDate} onChange={setReconDate} />
              </Field>
            </div>
            <Field label="یادداشت (اختیاری)" htmlFor="rec-note" error={errors.note}>
              <textarea
                id="rec-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={2}
              />
            </Field>
            {previewLarge ? (
              <p
                className="muted"
                style={{
                  fontSize: 12,
                  lineHeight: 1.9,
                  color: "#B45309",
                  display: "flex",
                  gap: 6,
                  marginBottom: 8,
                }}
              >
                <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 3 }} />
                اختلاف بزرگی دیده می‌شود. پیش از اصلاح، تراکنش‌های این کیف پول را
                بررسی کنید.
              </p>
            ) : null}
            <FormAlert message={error} />
            <button type="submit" className="btn" disabled={pending}>
              {pending ? <span className="spinner" /> : null}
              ثبت تطبیق
            </button>
          </form>
        </section>

        <section className="card flat" style={{ padding: 0, overflow: "hidden" }}>
          <div className="ch-h" style={{ padding: "16px 16px 0" }}>
            <h3>تراکنش‌های اخیر این کیف پول</h3>
          </div>
          {data.transactions.length === 0 ? (
            <div className="empty" style={{ padding: 24 }}>
              تراکنشی برای این کیف پول ثبت نشده است.
            </div>
          ) : (
            <div className="tw" style={{ maxHeight: 360 }}>
              <table className="rec-tx-table">
                <thead>
                  <tr>
                    <th>تراکنش</th>
                    <th>مبلغ</th>
                    <th>تأیید</th>
                  </tr>
                </thead>
                <tbody>
                  {data.transactions.map((transaction) => (
                    <tr key={transaction.id}>
                      <td>
                        <b>{transaction.title}</b>
                        <small style={{ display: "block" }} className="muted">
                          {formatJalali(transaction.date)}
                        </small>
                      </td>
                      <td className={transaction.type === "INCOME" ? "pos" : "neg"}>
                        {transaction.type === "INCOME" ? "+" : "−"}
                        {formatMoney(transaction.amount, currency)}
                      </td>
                      <td>
                        {transaction.verifiedAt ? (
                          <span className="pill g">تأیید‌شده</span>
                        ) : (
                          <button
                            type="button"
                            className="btn ghost sm"
                            disabled={pending}
                            onClick={() =>
                              run(
                                () => verifyTransaction({ id: transaction.id }),
                                "تراکنش تأیید شد",
                              )
                            }
                          >
                            تأیید
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {adjusting ? (
        <section
          className="card"
          style={{ marginBottom: 16, borderColor: "#6D5EF0", borderWidth: 1 }}
        >
          <h3>اصلاح موجودی — {adjusting.walletName}</h3>
          <div className="row" style={{ gap: 16, flexWrap: "wrap", margin: "8px 0 14px" }}>
            <span>
              <small className="muted">اختلاف: </small>
              <b>{formatMoney(Math.abs(adjusting.difference), currency)}</b>
            </span>
            <span>
              <small className="muted">باقی‌مانده قابل اصلاح: </small>
              <b>{formatMoney(Math.abs(adjusting.remaining), currency)}</b>
            </span>
            {adjusting.documentNumber ? (
              <span>
                <small className="muted">شماره سند: </small>
                <b>{adjusting.documentNumber}</b>
              </span>
            ) : null}
          </div>

          {adjusting.largeDifference ? (
            <p
              style={{
                fontSize: 12.5,
                lineHeight: 2,
                color: "#B45309",
                background: "#FEF3C7",
                border: "1px solid #FDE68A",
                borderRadius: 10,
                padding: "10px 12px",
                marginBottom: 12,
                display: "flex",
                gap: 8,
              }}
            >
              <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 4 }} />
              <span>
                اختلاف این سند بزرگ است. پیش از اصلاح، مطمئن شوید تراکنش ثبت‌نشده
                یا موجودی اولیه اشتباه نیست.
              </span>
            </p>
          ) : null}

          <form className="wform" onSubmit={submitAdjust} noValidate>
            <div className="wform-row">
              <Field
                label="دلیل اصلاح"
                htmlFor="adj-reason"
                error={adjustFieldErrors.reason}
                hint="الزامی"
              >
                <select
                  id="adj-reason"
                  value={adjustReason}
                  onChange={(event) => {
                    setAdjustReason(event.target.value);
                    if (adjustFieldErrors.reason) setAdjustFieldErrors({});
                  }}
                  required
                >
                  <option value="">انتخاب کنید…</option>
                  {ADJUSTMENT_REASON_VALUES.map((value) => (
                    <option key={value} value={value}>
                      {ADJUSTMENT_REASON_LABELS[value]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label={`مبلغ اصلاح (${currencyLabel(currency)})`}
                htmlFor="adj-amount"
                error={adjustFieldErrors.amount}
                hint="خالی بگذارید تا کل اختلاف اعمال شود"
              >
                <AmountInput
                  id="adj-amount"
                  value={adjustAmount}
                  onChange={setAdjustAmount}
                />
              </Field>
            </div>

            {adjusting.largeDifference ? (
              <label
                className="row"
                style={{ gap: 8, fontSize: 12.5, margin: "4px 0 12px" }}
              >
                <input
                  type="checkbox"
                  checked={ackLarge}
                  onChange={(event) => setAckLarge(event.target.checked)}
                />
                اختلاف بزرگ را بررسی کرده‌ام و اعمال اصلاح را تأیید می‌کنم
              </label>
            ) : null}

            <FormAlert message={adjustError} />
            <div className="row" style={{ gap: 8 }}>
              <button type="submit" className="btn" disabled={pending}>
                {pending ? <span className="spinner" /> : null}
                تأیید و ثبت اصلاح
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => setAdjusting(null)}
                disabled={pending}
              >
                انصراف
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {editing ? (
        <section
          className="card"
          style={{ marginBottom: 16, borderColor: "#2563EB", borderWidth: 1 }}
        >
          <h3>ویرایش پیش‌نویس سند</h3>
          <p className="muted" style={{ fontSize: 12.5, lineHeight: 2, marginBottom: 10 }}>
            تا زمانی که اصلاحی ثبت نشده، این سند قابل ویرایش است. پس از تأیید، سند
            قفل می‌شود.
          </p>
          <form onSubmit={submitEdit} noValidate>
            <div className="g2">
              <Field label={amountLabel(currency)} htmlFor="edit-actual">
                <AmountInput id="edit-actual" value={editActual} onChange={setEditActual} />
              </Field>
              <Field label="تاریخ تطبیق" htmlFor="edit-date">
                <JalaliDateInput id="edit-date" value={editDate} onChange={setEditDate} />
              </Field>
            </div>
            <Field label="دلیل (اختیاری)" htmlFor="edit-reason">
              <select
                id="edit-reason"
                value={editReason}
                onChange={(event) => setEditReason(event.target.value)}
              >
                <option value="">بدون دلیل</option>
                {ADJUSTMENT_REASON_VALUES.map((value) => (
                  <option key={value} value={value}>
                    {ADJUSTMENT_REASON_LABELS[value]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="یادداشت" htmlFor="edit-note">
              <textarea
                id="edit-note"
                value={editNote}
                onChange={(event) => setEditNote(event.target.value)}
                rows={2}
              />
            </Field>
            <FormAlert message={editError} />
            <div className="row" style={{ gap: 8 }}>
              <button type="submit" className="btn" disabled={pending}>
                {pending ? <span className="spinner" /> : null}
                ذخیره پیش‌نویس
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => setEditing(null)}
                disabled={pending}
              >
                انصراف
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {data.unverifiedCount > 0 || data.duplicates.length > 0 ? (
        <section className="card flat" style={{ marginBottom: 16, padding: "14px 16px" }}>
          <h3 style={{ marginBottom: 8 }}>نکات تطبیق</h3>
          {data.unverifiedCount > 0 && (
            <p className="muted" style={{ fontSize: 12.5, lineHeight: 2 }}>
              {data.unverifiedCount} تراکنش هنوز تأیید نشده است. پیش از اصلاح،
              تراکنش‌های ناشناخته را بررسی کنید.
            </p>
          )}
          {data.duplicates.length > 0 && (
            <ul className="list" style={{ marginTop: 4 }}>
              {data.duplicates.map((dup, index) => (
                <li className="row" key={`${dup.title}-${index}`}>
                  <div>
                    <b>{dup.title}</b>
                    <small>{formatJalali(dup.date)} • {dup.count} بار تکرار شده</small>
                  </div>
                  <b className={dup.type === "INCOME" ? "pos" : "neg"}>
                    {formatMoney(dup.amount, currency)}
                  </b>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      <section className="card flat" style={{ padding: 0, overflow: "hidden" }}>
        <div
          className="ch-h"
          style={{
            padding: "16px 16px 0",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <h3>اسناد تطبیق</h3>
          <Link className="btn ghost sm" href="/documents">
            <FileText size={14} />
            مرکز اسناد حسابداری
          </Link>
        </div>
        {data.history.length === 0 ? (
          <div className="empty" style={{ padding: 24 }}>
            هنوز تطبیقی برای این کیف پول ثبت نشده است.
          </div>
        ) : (
          <div className="tw">
            <table>
              <thead>
                <tr>
                  <th>سند</th>
                  <th>تاریخ</th>
                  <th>محاسبه‌شده</th>
                  <th>واقعی</th>
                  <th>اختلاف</th>
                  <th>باقی‌مانده</th>
                  <th>وضعیت</th>
                  <th aria-label="عملیات" />
                </tr>
              </thead>
              <tbody>
                {data.history.map((row) => {
                  const hasAdjustment =
                    row.adjustedAmount !== 0 || row.adjustmentTransactionId !== null;
                  const closed =
                    row.status === "ADJUSTED" ||
                    row.status === "DISMISSED" ||
                    row.reversalTransactionId !== null;
                  const canAdjust =
                    !closed && row.status !== "DISMISSED" && row.remaining !== 0;
                  return (
                    <tr key={row.id}>
                      <td>
                        {row.documentNumber ? (
                          <b style={{ fontFamily: "monospace", fontSize: 12.5 }}>
                            {row.documentNumber}
                          </b>
                        ) : (
                          <span className="pill n">پیش‌نویس</span>
                        )}
                        {row.reason ? (
                          <small style={{ display: "block" }} className="muted">
                            {ADJUSTMENT_REASON_LABELS[
                              row.reason as keyof typeof ADJUSTMENT_REASON_LABELS
                            ] ?? row.reason}
                          </small>
                        ) : null}
                      </td>
                      <td>
                        {formatJalali(row.reconciliationDate)}
                        {row.note ? (
                          <small style={{ display: "block" }} className="muted">
                            {row.note}
                          </small>
                        ) : null}
                      </td>
                      <td>{formatMoney(row.calculatedBalance, currency)}</td>
                      <td>{formatMoney(row.actualBalance, currency)}</td>
                      <td className={row.difference === 0 ? "pos" : "neg"}>
                        {row.difference > 0 ? "+" : row.difference < 0 ? "−" : ""}
                        {formatMoney(Math.abs(row.difference), currency)}
                      </td>
                      <td>
                        {row.remaining !== 0 ? (
                          <b style={{ color: "#B45309" }}>
                            {row.remaining > 0 ? "+" : "−"}
                            {formatMoney(Math.abs(row.remaining), currency)}
                          </b>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        <span
                          className={`pill ${
                            row.status === "ADJUSTED"
                              ? "g"
                              : row.status === "PARTIALLY_ADJUSTED"
                                ? "b"
                                : row.status === "DISMISSED"
                                  ? "n"
                                  : row.status === "VERIFIED"
                                    ? "b"
                                    : ""
                          }`}
                        >
                          {RECONCILIATION_STATUS_LABELS[
                            row.status as keyof typeof RECONCILIATION_STATUS_LABELS
                          ] ?? row.status}
                        </span>
                        {row.reversalTransactionId ? (
                          <small style={{ display: "block" }} className="muted">
                            برگشت‌خورده
                          </small>
                        ) : null}
                      </td>
                      <td>
                        <div className="tacts">
                          {!closed && !hasAdjustment && row.status !== "VERIFIED" ? (
                            <button
                              type="button"
                              className="tact"
                              title="تأیید تطبیق"
                              aria-label="تأیید تطبیق"
                              disabled={pending}
                              onClick={() =>
                                run(
                                  () => verifyReconciliation(row.id),
                                  "تطبیق تأیید شد",
                                )
                              }
                            >
                              <CheckCircle2 />
                            </button>
                          ) : null}
                          {canAdjust ? (
                            <button
                              type="button"
                              className="tact"
                              title="تطبیق و اصلاح موجودی"
                              aria-label="تطبیق و اصلاح موجودی"
                              disabled={pending}
                              onClick={() => startAdjust(row)}
                            >
                              <Wrench />
                            </button>
                          ) : null}
                          {row.isDraft && !hasAdjustment ? (
                            <>
                              <button
                                type="button"
                                className="tact"
                                title="ویرایش پیش‌نویس"
                                aria-label="ویرایش پیش‌نویس"
                                disabled={pending}
                                onClick={() => startEdit(row)}
                              >
                                <Pencil />
                              </button>
                              <button
                                type="button"
                                className="tact del"
                                title="حذف پیش‌نویس"
                                aria-label="حذف پیش‌نویس"
                                disabled={pending}
                                onClick={() => confirmAction(row, "delete")}
                              >
                                <Trash2 />
                              </button>
                            </>
                          ) : null}
                          {!closed && !hasAdjustment && !row.isDraft ? (
                            <button
                              type="button"
                              className="tact del"
                              title="رد تطبیق"
                              aria-label="رد تطبیق"
                              disabled={pending}
                              onClick={() => confirmAction(row, "dismiss")}
                            >
                              <CircleSlash />
                            </button>
                          ) : null}
                          {row.adjustedAmount !== 0 && !row.reversalTransactionId ? (
                            <button
                              type="button"
                              className="tact"
                              title="برگشت اصلاح"
                              aria-label="برگشت اصلاح"
                              disabled={pending}
                              onClick={() => confirmAction(row, "reverse")}
                            >
                              <Undo2 />
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
