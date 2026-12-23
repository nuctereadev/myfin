"use client";

import { Plus } from "lucide-react";
import { useModal } from "@/components/modals/ModalProvider";

export function WalletQuickTransactionButton({
  walletId,
  label = "ثبت تراکنش",
}: {
  walletId: string;
  label?: string;
}) {
  const { open } = useModal();
  return (
    <button
      type="button"
      className="btn sm"
      onClick={() => open({ kind: "transaction", presetWalletId: walletId })}
    >
      <Plus size={15} />
      {label}
    </button>
  );
}
