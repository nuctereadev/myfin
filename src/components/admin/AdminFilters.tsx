"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { RotateCcw, Search, X } from "lucide-react";

export function AdminFilters({
  initialQuery,
  initialStatus,
  initialRole,
}: {
  initialQuery: string;
  initialStatus: string;
  initialRole: string;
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
      const suffix = params.toString();
      router.replace(suffix ? `${pathname}?${suffix}` : pathname, { scroll: false });
    }, 300);

    return () => clearTimeout(timer);
  }, [query, router, pathname, searchParams]);

  function update(key: string, value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    const suffix = params.toString();
    router.replace(suffix ? `${pathname}?${suffix}` : pathname, { scroll: false });
  }

  function reset() {
    router.replace(pathname, { scroll: false });
  }

  const hasFilters = Boolean(query.trim() || initialStatus || initialRole);

  return (
    <div className="tools admin-tools">
      <label className="search">
        <Search size={16} />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="جستجوی نام یا ایمیل…"
          aria-label="جستجوی کاربر"
        />
        {query ? (
          <button type="button" onClick={() => setQuery("")} aria-label="پاک کردن جستجو">
            <X size={16} />
          </button>
        ) : null}
      </label>

      <select
        className="sel"
        value={initialStatus}
        onChange={(event) => update("status", event.target.value)}
        aria-label="وضعیت حساب"
      >
        <option value="">همه وضعیت‌ها</option>
        <option value="ACTIVE">فعال</option>
        <option value="SUSPENDED">تعلیق‌شده</option>
      </select>

      <select
        className="sel"
        value={initialRole}
        onChange={(event) => update("role", event.target.value)}
        aria-label="نقش کاربر"
      >
        <option value="">همه نقش‌ها</option>
        <option value="USER">کاربر</option>
        <option value="ADMIN">مدیر</option>
        <option value="SUPER_ADMIN">مدیر ارشد</option>
      </select>

      {hasFilters ? (
        <button type="button" className="btn sm ghost" onClick={reset}>
          <RotateCcw size={14} />
          پاک کردن
        </button>
      ) : null}
    </div>
  );
}
