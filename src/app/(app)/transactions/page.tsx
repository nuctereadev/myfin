import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getTransactions, type RangeKey } from "@/lib/data";
import { isCategoryKey } from "@/lib/constants";
import { fa } from "@/lib/format";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { OpenModalButton } from "@/components/ui/OpenModalButton";
import { TransactionFilters } from "@/components/transactions/TransactionFilters";
import { TransactionTable } from "@/components/transactions/TransactionTable";

export const metadata: Metadata = {
  title: "تراکنش‌ها",
};

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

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

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user, preferences } = await requireUser();
  const params = await searchParams;

  const q = first(params.q).slice(0, 80).trim();
  const rawCategory = first(params.category);
  const category = isCategoryKey(rawCategory) ? rawCategory : "";
  const rawRange = first(params.range);
  const range: RangeKey = RANGES.includes(rawRange as RangeKey)
    ? (rawRange as RangeKey)
    : "all";
  const page = Math.max(1, Number(first(params.page)) || 1);

  const result = await getTransactions(user.id, { q, category, range, page });
  const currency = preferences.currency;
  const hasFilters = Boolean(q || category || range !== "all");

  return (
    <div>
      <PageHeader
        title="تراکنش‌ها"
        subtitle={`${fa(result.total)} تراکنش ثبت شده است`}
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

      {result.rows.length === 0 ? (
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

      {result.pageCount > 1 ? (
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
