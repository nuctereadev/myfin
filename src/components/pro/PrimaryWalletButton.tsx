"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pin } from "lucide-react";
import { setPrimaryWallet } from "@/lib/pro-actions";
import { useToast } from "@/components/providers/ToastProvider";

export function PrimaryWalletButton({ id }: { id: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  async function makePrimary() {
    setBusy(true);
    try {
      const result = await setPrimaryWallet(id);
      if (result.ok) {
        toast("به‌عنوان کیف پول اصلی انتخاب شد");
        router.refresh();
      } else {
        toast(result.error ?? "انتخاب کیف پول اصلی انجام نشد", "error");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      className="btn ghost sm"
      onClick={makePrimary}
      disabled={busy}
      title="نمایش این کیف پول در نوار کناری به‌عنوان حساب اصلی"
    >
      {busy ? <span className="spinner" /> : <Pin size={15} />}
      کیف پول اصلی
    </button>
  );
}
