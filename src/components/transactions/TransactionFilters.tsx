"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, X } from "lucide-react";
import { CATEGORIES, CATEGORY_KEYS } from "@/lib/constants";

const RANGES = [
  { value: "all", label: "همه زمان‌ها" },
  { value: "month", label: "این ماه" },
  { value: "3m", label: "۳ ماه اخیر" },
  { value: "year", label: "امسال" },
];

export function TransactionFilters({
  initialQuery,
  initialCategory,
  initialRange,
}: {
  initialQuery: string;
  initialCategory: string;
  initialRange: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [query, setQuery] = useState(initialQuery);

  useEffect(() => {
    const timer = setTimeout(() => {
      const current = searchParams.get("q") ?? "";
      const trimmed = query.trim();
      if (trimmed === current) return;

      const params = new URLSearchParams(searchParams.toString());
      if (trimmed) params.set("q", trimmed);
      else params.delete("q");
      params.delete("page");
      const suffix = params.toString();
      router.replace(suffix ? `${pathname}?${suffix}` : pathname, { scroll: false });
    }, 350);

    return () => clearTimeout(timer);
  }, [query, router, pathname, searchParams]);

  function update(key: string, value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value && value !== "all") params.set(key, value);
    else params.delete(key);
    params.delete("page");
    const suffix = params.toString();
    router.replace(suffix ? `${pathname}?${suffix}` : pathname, { scroll: false });
  }

  return (
    <div className="tools">
      <label className="search">
        <Search />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="جستجو در عنوان یا یادداشت…"
          aria-label="جستجوی تراکنش"
        />
        {query ? (
          <button type="button" onClick={() => setQuery("")} aria-label="پاک کردن جستجو">
            <X />
          </button>
        ) : null}
      </label>

      <select
        className="sel"
        value={initialCategory || "all"}
        onChange={(event) => update("category", event.target.value)}
        aria-label="دسته‌بندی"
      >
        <option value="all">همه دسته‌ها</option>
        {CATEGORY_KEYS.map((key) => (
          <option key={key} value={key}>
            {CATEGORIES[key].label}
          </option>
        ))}
      </select>

      <select
        className="sel"
        value={initialRange || "all"}
        onChange={(event) => update("range", event.target.value)}
        aria-label="بازه زمانی"
      >
        {RANGES.map((range) => (
          <option key={range.value} value={range.value}>
            {range.label}
          </option>
        ))}
      </select>
    </div>
  );
}
