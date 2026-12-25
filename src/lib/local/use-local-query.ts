"use client";

import { useEffect, useRef, useState } from "react";
import { useDataAdapter } from "@/lib/adapter/context";
import { subscribeLocalStore } from "@/lib/local/client-store";

/**
 * Resolves view data from SSR `initialData` in Web mode, or loads and tracks
 * live SQLite updates via `subscribeLocalStore` in Local mode.
 */
export function useAdapterQuery<T>(
  initialData: T | undefined,
  loader: () => Promise<T>,
  deps: readonly unknown[] = [],
): { data: T | null; error: string | null; loading: boolean } {
  const adapter = useDataAdapter();
  const [localData, setLocalData] = useState<T | null>(initialData ?? null);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  useEffect(() => {
    if (adapter.mode !== "local") return;
    return subscribeLocalStore(() => setRevision((v) => v + 1));
  }, [adapter.mode]);

  useEffect(() => {
    if (adapter.mode !== "local") return;
    let active = true;
    setError(null);
    loaderRef
      .current()
      .then((next) => {
        if (active) setLocalData(next);
      })
      .catch((cause) => {
        if (active) {
          setError(
            cause instanceof Error ? cause.message : "بارگذاری داده‌ها ممکن نشد",
          );
        }
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adapter.mode, revision, ...deps]);

  if (adapter.mode === "web") {
    return {
      data: initialData ?? null,
      error: null,
      loading: initialData === undefined,
    };
  }

  return {
    data: localData,
    error,
    loading: localData === null && error === null,
  };
}
