"use client";

import { useTransition } from "react";
import { Wallet } from "lucide-react";
import { useDataAdapter } from "@/lib/adapter/context";
import { useToast } from "@/components/providers/ToastProvider";

/** Moves legacy cash (transactions with no wallet) into a primary "صندوق" wallet. */
export function AdoptUnassignedCashButton() {
  const adapter = useDataAdapter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  function run() {
    startTransition(async () => {
      try {
        const result = await adapter.wallets.adoptUnassignedCash();
        if (result.ok) {
          toast("موجودی فعلی به کیف پول صندوق منتقل شد");
          adapter.refresh();
          return;
        }
        toast(result.error ?? "انتقال موجودی انجام نشد", "error");
      } catch {
        toast("انتقال موجودی انجام نشد؛ دوباره تلاش کن", "error");
      }
    });
  }

  return (
    <button
      type="button"
      className="btn sm wal-legacy-btn"
      onClick={run}
      disabled={pending}
    >
      {pending ? <span className="spinner" /> : <Wallet size={14} />}
      انتقال به صندوق
    </button>
  );
}
