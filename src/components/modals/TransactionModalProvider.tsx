"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import type { Currency } from "@/lib/currency";
import type { CategoryOption } from "@/lib/local/categories";
import { MODAL_TITLES, type ModalState } from "./types";
import { ModalContext, type ModalContextValue, type WalletOption } from "./ModalContext";
import { TransactionForm } from "@/components/forms/TransactionForm";
import { TransactionDetail } from "@/components/transactions/TransactionDetail";
import { DeleteForm } from "@/components/forms/DeleteForm";

/**
 * Transaction-only modal host for the local route layout. It never imports
 * server actions or Prisma-backed forms.
 */
export function TransactionModalProvider({
  currency,
  categories,
  wallets = [],
  advancedTransactions = false,
  multipleWallets = false,
  thirdPartyPurchases = false,
  children,
}: {
  currency: Currency;
  categories: CategoryOption[];
  wallets?: WalletOption[];
  advancedTransactions?: boolean;
  multipleWallets?: boolean;
  thirdPartyPurchases?: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [state, setState] = useState<ModalState | null>(null);
  const close = useCallback(() => setState(null), []);
  const finishLocal = useCallback(() => setState(null), []);

  useEffect(() => {
    setState(null);
  }, [pathname]);

  useEffect(() => {
    if (!state) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setState(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [state]);

  const value = useMemo<ModalContextValue>(
    () => ({
      open: setState,
      close,
      currency,
      categories,
      wallets,
      advancedTransactions,
      multipleWallets,
      thirdPartyPurchases,
    }),
    [
      advancedTransactions,
      categories,
      close,
      currency,
      multipleWallets,
      thirdPartyPurchases,
      wallets,
    ],
  );

  const title = state ? MODAL_TITLES[state.kind] : "";

  return (
    <ModalContext.Provider value={value}>
      {children}
      <div
        className={`modal${state ? " open" : ""}`}
        aria-hidden={!state}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) close();
        }}
      >
        <div className="dlg" role="dialog" aria-modal="true" aria-label={title}>
          <header>
            <h3>{title}</h3>
            <button type="button" className="ib" onClick={close} aria-label="بستن">
              <X />
            </button>
          </header>

          {state?.kind === "transaction" ? (
            <TransactionForm
              initial={state.data}
              presetWalletId={state.presetWalletId}
              currency={currency}
              wallets={wallets}
              advancedTransactions={advancedTransactions}
              multipleWallets={multipleWallets}
              thirdPartyPurchases={thirdPartyPurchases}
              onDone={finishLocal}
            />
          ) : null}
          {state?.kind === "transactionDetail" ? (
            <TransactionDetail data={state.data} />
          ) : null}
          {state?.kind === "delete" ? (
            <DeleteForm
              message={state.data.message}
              run={state.data.run}
              onDone={finishLocal}
            />
          ) : null}
        </div>
      </div>
    </ModalContext.Provider>
  );
}
