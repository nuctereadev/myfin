"use client";

import type { ReactNode } from "react";
import { setHideBalance } from "@/lib/actions";
import { BalancePrivacyProvider } from "./BalancePrivacyProvider";

/** Server-backed privacy toggle for the still-server layouts. */
export function ServerBalancePrivacyProvider({
  initialHidden,
  children,
}: {
  initialHidden: boolean;
  children: ReactNode;
}) {
  return (
    <BalancePrivacyProvider
      initialHidden={initialHidden}
      persist={(next) => setHideBalance(next)}
    >
      {children}
    </BalancePrivacyProvider>
  );
}
