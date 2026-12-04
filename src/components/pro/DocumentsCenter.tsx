"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileText, RotateCcw, Search } from "lucide-react";
import type { AccountingDocumentCenter } from "@/lib/pro-data";
import { RECONCILIATION_STATUS_LABELS } from "@/lib/pro-constants";
import { ADJUSTMENT_REASON_LABELS } from "@/lib/validations";
import { formatJalali } from "@/lib/format";
import { formatMoney, type Currency } from "@/lib/currency";
import { JalaliDateInput } from "@/components/ui/JalaliDateInput";

export function DocumentsCenter({
  center,
  currency,
  search,
}: {
  center: AccountingDocumentCenter;
  currency: Currency;
  search: Record<string, string>;
}) {
  const router = useRouter();
  const [dateFrom, setDateFrom] = useState(search.dateFrom ?? "");
  const [dateTo, setDateTo] = useState(search.dateTo ?? "");

  const activeFilters = Object.entries(search).filter(([, value]) => value);

  return (
    <div>
      <section className="card flat" style={{ marginBottom: 16, padding: "16px" }}>
        <form
          method="GET"
          action="/documents"
          className="grid-fill"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const query = new URLSearchParams();
            for (const [key, value] of form.entries()) {
              if (typeof value === "string" && value.trim()) {
                query.set(key, value.trim());
              }
            }
            if (dateFrom) query.set("dateFrom", dateFrom);
            if (dateTo) query.set("dateTo", dateTo);
            router.push(`/documents${query.toString() ? `?${query}` : ""}`);
          }}
        >
          <label className="fld">
            <span>شماره سند</span>
            <input
              name="number"
              defaultValue={search.number ?? ""}
              placeholder="ADJ-1405-00001"
            />
          </label>
          <label className="fld">
            <span>کیف پول</span>
            <select name="walletId" defaultValue={search.walletId ?? ""}>
              <option value="">همه کیف پول‌ها</option>
              {center.wallets.map((wallet) => (
                <option key={wallet.id} value={wallet.id}>
                  {wallet.name}
                </option>
              ))}
            </select>
          </label>
          <label className="fld">
            <span>دلیل</span>
            <select name="reason" defaultValue={search.reason ?? ""}>
              <option value="">همه دلایل</option>
              {Object.entries(ADJUSTMENT_REASON_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="fld">
            <span>وضعیت</span>
            <select name="status" defaultValue={search.status ?? ""}>
              <option value="">همه وضعیت‌ها</option>
              {Object.entries(RECONCILIATION_STATUS_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="fld">
            <span>نوع اثر</span>
            <select name="direction" defaultValue={search.direction ?? ""}>
              <option value="">همه</option>
              <option value="INCREASE">افزایش موجودی</option>
              <option value="DECREASE">کاهش موجودی</option>
            </select>
          </label>
          <div className="fld">
            <span>از تاریخ</span>
            <JalaliDateInput value={dateFrom} onChange={setDateFrom} />
          </div>
          <div className="fld">
            <span>تا تاریخ</span>
            <JalaliDateInput value={dateTo} onChange={setDateTo} />
          </div>
          <label className="fld">
            <span>حداقل مبلغ</span>
            <input
              name="minAmount"
              inputMode="numeric"
              defaultValue={search.minAmount ?? ""}
            />
          </label>
          <label className="fld">
            <span>حداکثر مبلغ</span>
            <input
              name="maxAmount"
              inputMode="numeric"
              defaultValue={search.maxAmount ?? ""}
            />
          </label>
          <div className="row" style={{ gap: 8, alignItems: "flex-end" }}>
            <button type="submit" className="btn">
              <Search size={15} />
              جست‌وجو
            </button>
            <Link className="btn ghost" href="/documents">
              <RotateCcw size={15} />
              پاک‌کردن
            </Link>
          </div>
        </form>
      </section>

      <div className="g3" style={{ marginBottom: 16 }}>
        <article className="card sc" style={{ ["--c" as string]: "#6D5EF0" }}>
          <span className="ic">
            <FileText />
          </span>
          <small>تعداد اسناد</small>
          <b>{center.totals.count}</b>
          <em>
            {activeFilters.length > 0
              ? `${activeFilters.length} فیلتر فعال`
              : "همه اسناد"}
          </em>
        </article>
        <article className="card sc" style={{ ["--c" as string]: "#10B981" }}>
          <span className="ic">
            <FileText />
          </span>
          <small>مبلغ اصلاح‌شده</small>
          <b>{formatMoney(center.totals.adjusted, currency)}</b>
          <em>جمع اصلاحات تأییدشده</em>
        </article>
        <article className="card sc" style={{ ["--c" as string]: "#F59E0B" }}>
          <span className="ic">
            <FileText />
          </span>
          <small>باقی‌مانده قابل اصلاح</small>
          <b>{formatMoney(center.totals.outstanding, currency)}</b>
          <em>اختلافات باز</em>
        </article>
      </div>

      <section className="card flat" style={{ padding: 0, overflow: "hidden" }}>
        <div className="ch-h" style={{ padding: "16px 16px 0" }}>
          <h3>اسناد حسابداری</h3>
        </div>
        {center.documents.length === 0 ? (
          <div className="empty" style={{ padding: 32 }}>
            <span className="art">
              <FileText />
            </span>
            <b>سندی پیدا نشد</b>
            <p>فیلترها را تغییر دهید یا ابتدا یک تطبیق موجودی ثبت کنید.</p>
            <Link className="btn" href="/reconciliation">
              رفتن به تطبیق موجودی
            </Link>
          </div>
        ) : (
          <div className="tw">
            <table>
              <thead>
                <tr>
                  <th>شماره سند</th>
                  <th>تاریخ</th>
                  <th>کیف پول</th>
                  <th>موجودی محاسبه‌شده</th>
                  <th>موجودی واقعی</th>
                  <th>اختلاف</th>
                  <th>اصلاح‌شده</th>
                  <th>باقی‌مانده</th>
                  <th>دلیل</th>
                  <th>وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {center.documents.map((doc) => (
                  <tr key={doc.id}>
                    <td>
                      {doc.documentNumber ? (
                        <b style={{ fontFamily: "monospace", fontSize: 12.5 }}>
                          {doc.documentNumber}
                        </b>
                      ) : (
                        <span className="pill n">پیش‌نویس</span>
                      )}
                    </td>
                    <td className="muted">{formatJalali(doc.date)}</td>
                    <td>
                      <b>{doc.walletName}</b>
                    </td>
                    <td>{formatMoney(doc.calculatedBalance, currency)}</td>
                    <td>{formatMoney(doc.actualBalance, currency)}</td>
                    <td className={doc.difference === 0 ? "pos" : "neg"}>
                      {doc.difference > 0 ? "+" : doc.difference < 0 ? "−" : ""}
                      {formatMoney(Math.abs(doc.difference), currency)}
                    </td>
                    <td>{formatMoney(doc.adjustedAmount, currency)}</td>
                    <td>
                      {doc.remaining !== 0 ? (
                        <b style={{ color: "#B45309" }}>
                          {formatMoney(Math.abs(doc.remaining), currency)}
                        </b>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td className="muted" style={{ fontSize: 12 }}>
                      {doc.reason
                        ? ADJUSTMENT_REASON_LABELS[
                            doc.reason as keyof typeof ADJUSTMENT_REASON_LABELS
                          ] ?? doc.reason
                        : "—"}
                    </td>
                    <td>
                      <span
                        className={`pill ${
                          doc.status === "ADJUSTED"
                            ? "g"
                            : doc.status === "PARTIALLY_ADJUSTED"
                              ? "b"
                              : doc.status === "DISMISSED"
                                ? "n"
                                : ""
                        }`}
                      >
                        {RECONCILIATION_STATUS_LABELS[
                          doc.status as keyof typeof RECONCILIATION_STATUS_LABELS
                        ] ?? doc.status}
                      </span>
                      {doc.isReversed ? (
                        <small style={{ display: "block" }} className="muted">
                          برگشت‌خورده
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
  );
}
