"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { isCategoryKey } from "@/lib/constants";
import { fa } from "@/lib/format";
import { useDataAdapter } from "@/lib/adapter/context";
import type {
  RangeKey,
  TransactionListResult,
} from "@/lib/types";
import { useModal } from "@/components/modals/ModalContext";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { OpenModalButton } from "@/components/ui/OpenModalButton";
import { TransactionFilters } from "./TransactionFilters";
import { TransactionTable } from "./TransactionTable";

const RANGES: RangeKey[] = ["all", "month", "3m", "year"];

function pageHref(params: {
  q: string;
  category: string;
  range: string;
  page: number;
}): string {
  const search = new URLSearchParams();
  if (params.q) search.set("q", params.q);
  if (params.category) search.set("category", params.category);
  if (params.range !== "all") search.set("range", params.range);
  if (params.page > 1) search.set("page", String(params.page));
  const suffix = search.toString();
  return suffix ? `/transactions?${suffix}` : "/transactions";
}

export function TransactionsView({
  initialResult,
}: {
  initialResult?: TransactionListResult;
} = {}) {
  const { currency } = useModal();
  const adapter = useDataAdapter();
  const searchParams = useSearchParams();

  const q = (searchParams.get("q") ?? "").slice(0, 80).trim();
  const rawCategory = searchParams.get("category") ?? "";
  const category = isCategoryKey(rawCategory) ? rawCategory : "";
  const rawRange = searchParams.get("range") ?? "";
  const range: RangeKey = RANGES.includes(rawRange as RangeKey)
    ? (rawRange as RangeKey)
    : "all";
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);

  const [localResult, setLocalResult] = useState<TransactionListResult | null>(
    initialResult ?? null,
  );
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (adapter.mode !== "local") return;
    return adapter.transactions.subscribe(() => setRevision((value) => value + 1));
  }, [adapter]);

  useEffect(() => {
    if (adapter.mode !== "local") return;
    let active = true;
    setError(null);
    adapter.transactions
      .list({ q, category, range, page })
      .then((next) => {
        if (active) setLocalResult(next);
      })
      .catch((cause) => {
        if (!active) return;
        setLocalResult({ rows: [], total: 0, page: 1, pageCount: 1 });
        setError(cause instanceof Error ? cause.message : "بارگذاری تراکنش‌ها ممکن نشد");
      });
    return () => {
      active = false;
    };
  }, [adapter, q, category, range, page, revision]);

  const result = adapter.mode === "web" ? (initialResult ?? localResult) : localResult;

  const total = result?.total ?? 0;
  const hasFilters = Boolean(q || category || range !== "all");

  return (
    <div>
      <PageHeader
        title="تراکنش‌ها"
        subtitle={`${fa(total)} تراکنش ثبت شده است`}
        actions={
          <OpenModalButton state={{ kind: "transaction" }}>
            <Plus />
            ثبت تراکنش
          </OpenModalButton>
        }
      />

      <TransactionFilters
        initialQuery={q}
        initialCategory={category}
        initialRange={range}
      />

      {!result ? (
        <div className="card flat">
          <p className="muted" style={{ padding: 16 }}>
            در حال بارگذاری…
          </p>
        </div>
      ) : error ? (
        <div className="card flat">
          <EmptyState
            icon="AlertTriangle"
            title="بارگذاری تراکنش‌ها ممکن نشد"
            description={error}
          />
        </div>
      ) : result.rows.length === 0 ? (
        hasFilters ? (
          <div className="card flat">
            <EmptyState
              icon="Search"
              title="تراکنشی با این فیلترها پیدا نشد"
              description="عبارت جستجو یا فیلترها را تغییر بده تا نتایج بیشتری ببینی."
              action={
                <Link className="btn ghost" href="/transactions">
                  پاک کردن فیلترها
                </Link>
              }
            />
          </div>
        ) : (
          <div className="card flat">
            <EmptyState
              icon="ArrowLeftRight"
              title="هنوز تراکنشی ثبت نکرده‌ای"
              description="اولین درآمد یا هزینه‌ات را ثبت کن تا موجودی، نمودارها و گزارش‌ها ساخته شوند."
              action={
                <OpenModalButton state={{ kind: "transaction" }}>
                  <Plus />
                  ثبت اولین تراکنش
                </OpenModalButton>
              }
            />
          </div>
        )
      ) : (
        <div className="card flat" style={{ padding: 0, overflow: "hidden" }}>
          <TransactionTable transactions={result.rows} currency={currency} />
        </div>
      )}

      {result && result.pageCount > 1 ? (
        <div className="spread" style={{ marginTop: 14 }}>
          <small>
            صفحه {fa(result.page)} از {fa(result.pageCount)} • {fa(result.total)} نتیجه
          </small>
          <div style={{ display: "flex", gap: 8 }}>
            {result.page > 1 ? (
              <Link
                className="btn ghost sm"
                href={pageHref({ q, category, range, page: result.page - 1 })}
              >
                قبلی
              </Link>
            ) : (
              <span className="btn ghost sm" style={{ opacity: 0.5 }}>
                قبلی
              </span>
            )}
            {result.page < result.pageCount ? (
              <Link
                className="btn ghost sm"
                href={pageHref({ q, category, range, page: result.page + 1 })}
              >
                بعدی
              </Link>
            ) : (
              <span className="btn ghost sm" style={{ opacity: 0.5 }}>
                بعدی
              </span>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
