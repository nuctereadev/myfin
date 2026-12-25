"use client";

import { createContext, useContext } from "react";
import type { Currency } from "@/lib/currency";
import type { CategoryOption } from "@/lib/local/categories";
import type { ModalState } from "./types";

export interface WalletOption {
  id: string;
  name: string;
  isPrimary?: boolean;
}

export interface ModalContextValue {
  open: (state: ModalState) => void;
  close: () => void;
  currency: Currency;
  categories: CategoryOption[];
  wallets: WalletOption[];
  advancedTransactions: boolean;
  multipleWallets: boolean;
  thirdPartyPurchases: boolean;
}

export const ModalContext = createContext<ModalContextValue | null>(null);

export function useModal() {
  const context = useContext(ModalContext);
  if (!context) {
    throw new Error("useModal must be used inside ModalProvider");
  }
  return context;
}
