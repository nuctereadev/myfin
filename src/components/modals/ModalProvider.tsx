"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { X } from "lucide-react";
import type { Currency } from "@/lib/currency";
import { MODAL_TITLES, type ModalState } from "./types";
import { TransactionForm } from "@/components/forms/TransactionForm";
import { TransactionDetail } from "@/components/transactions/TransactionDetail";
import { PaymentForm } from "@/components/forms/PaymentForm";
import { GoalForm } from "@/components/forms/GoalForm";
import { FundGoalForm } from "@/components/forms/FundGoalForm";
import { BudgetForm } from "@/components/forms/BudgetForm";
import { InvestmentForm } from "@/components/forms/InvestmentForm";
import { DeleteForm } from "@/components/forms/DeleteForm";
import { PayPaymentForm } from "@/components/forms/PayPaymentForm";
import { TransferForm } from "@/components/forms/TransferForm";
import { CategoryForm } from "@/components/forms/CategoryForm";
import type { CategoryOption } from "@/lib/categories";

interface ModalContextValue {
  open: (state: ModalState) => void;
  close: () => void;
  currency: Currency;
  categories: CategoryOption[];
  wallets: WalletOption[];
  advancedTransactions: boolean;
  multipleWallets: boolean;
  thirdPartyPurchases: boolean;
}

export interface WalletOption {
  id: string;
  name: string;
  isPrimary?: boolean;
}

const ModalContext = createContext<ModalContextValue | null>(null);

function modalTitle(state: ModalState | null): string {
  if (!state) return "";
  if (state.kind === "delete") return "تأیید حذف";
  if ("data" in state && state.data) {
    switch (state.kind) {
      case "transaction":
        return "ویرایش تراکنش";
      case "payment":
        return "ویرایش پرداخت";
      case "goal":
        return "ویرایش هدف";
      case "budget":
        return "ویرایش بودجه";
      case "investment":
        return "ویرایش سرمایه‌گذاری";
      default:
        break;
    }
  }
  return MODAL_TITLES[state.kind];
}

export function ModalProvider({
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
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState<ModalState | null>(null);

  const close = useCallback(() => setState(null), []);
  const finish = useCallback(() => {
    setState(null);
    router.refresh();
  }, [router]);
  // Transaction writes live in local SQLite and refresh through subscriptions.
  const finishLocal = useCallback(() => {
    setState(null);
  }, []);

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
        <div
          className="dlg"
          role="dialog"
          aria-modal="true"
          aria-label={modalTitle(state)}
        >
          <header>
            <h3>{modalTitle(state)}</h3>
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
          {state?.kind === "payment" ? (
            <PaymentForm initial={state.data} currency={currency} onDone={finish} />
          ) : null}
          {state?.kind === "pay" ? (
            <PayPaymentForm data={state.data} currency={currency} onDone={finish} />
          ) : null}
          {state?.kind === "transfer" ? (
            <TransferForm data={state.data} currency={currency} onDone={finish} />
          ) : null}
          {state?.kind === "category" ? <CategoryForm onDone={finish} /> : null}
          {state?.kind === "goal" ? (
            <GoalForm initial={state.data} currency={currency} onDone={finish} />
          ) : null}
          {state?.kind === "fund" ? (
            <FundGoalForm data={state.data} currency={currency} onDone={finish} />
          ) : null}
          {state?.kind === "withdraw" ? (
            <FundGoalForm
              data={{ ...state.data, direction: "WITHDRAW" }}
              currency={currency}
              onDone={finish}
            />
          ) : null}
          {state?.kind === "budget" ? (
            <BudgetForm initial={state.data} currency={currency} onDone={finish} />
          ) : null}
          {state?.kind === "investment" ? (
            <InvestmentForm initial={state.data} currency={currency} onDone={finish} />
          ) : null}
          {state?.kind === "delete" ? (
            <DeleteForm
              message={state.data.message}
              run={state.data.run}
              onDone={state.data.local ? finishLocal : finish}
            />
          ) : null}
        </div>
      </div>
    </ModalContext.Provider>
  );
}

export function useModal() {
  const context = useContext(ModalContext);
  if (!context) {
    throw new Error("useModal must be used inside ModalProvider");
  }
  return context;
}
