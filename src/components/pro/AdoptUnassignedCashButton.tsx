"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Wallet } from "lucide-react";
import { adoptUnassignedCash } from "@/lib/pro-actions";
import { useToast } from "@/components/providers/ToastProvider";

/** Moves legacy cash (transactions with no wallet) into a primary "صندوق" wallet. */
export function AdoptUnassignedCashButton() {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  function run() {
    startTransition(async () => {
      try {
        const result = await adoptUnassignedCash();
        if (result.ok) {
          toast("موجودی فعلی به کیف پول صندوق منتقل شد");
          router.refresh();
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
