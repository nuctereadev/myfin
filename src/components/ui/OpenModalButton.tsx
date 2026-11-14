"use client";

import type { ReactNode } from "react";
import { useModal } from "@/components/modals/ModalProvider";

type CreateModalState =
  | { kind: "transaction" }
  | { kind: "payment" }
  | { kind: "goal" }
  | { kind: "budget" }
  | { kind: "category" }
  | { kind: "investment" };

export function OpenModalButton({
  state,
  children,
  className = "btn",
}: {
  state: CreateModalState;
  children: ReactNode;
  className?: string;
}) {
  const { open } = useModal();
  return (
    <button type="button" className={className} onClick={() => open(state)}>
      {children}
    </button>
  );
}
