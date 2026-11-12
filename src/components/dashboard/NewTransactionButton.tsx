"use client";

import { Zap } from "lucide-react";
import { useModal } from "@/components/modals/ModalProvider";

export function NewTransactionButton() {
  const { open } = useModal();
  return (
    <button
      type="button"
      className="cta"
      onClick={() => open({ kind: "transaction" })}
    >
      <Zap />
      ثبت تراکنش جدید
    </button>
  );
}
