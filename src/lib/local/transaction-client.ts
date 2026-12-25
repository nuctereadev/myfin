import type { ActionResult } from "@/lib/validations";
import { getLocalDriver } from "./database-client";
import { LOCAL_USER_ID } from "./tables";
import { notifyReferenceChanged } from "./reference-events";
import {
  createLocalTransactions,
  type LocalTransactions,
  type TransactionCallOptions,
  type TransactionChange,
  type TransactionFilters,
  type TransactionListResult,
} from "./transactions";

type Listener = () => void;
const listeners = new Set<Listener>();

/** Subscribe to local transaction writes; the UI re-queries local SQLite. */
export function subscribeTransactions(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emitChange(change: TransactionChange): void {
  void change;
  for (const listener of Array.from(listeners)) listener();
  // Wallet balances, cash totals and notifications depend on transactions.
  notifyReferenceChanged("transactions");
}

let storePromise: Promise<LocalTransactions> | null = null;

function getStore(): Promise<LocalTransactions> {
  if (!storePromise) {
    storePromise = getLocalDriver()
      .then((driver) => createLocalTransactions({ driver, onChange: emitChange }))
      .catch((error) => {
        storePromise = null;
        throw error;
      });
  }
  return storePromise;
}

export async function getTransactions(
  filters: TransactionFilters = {},
): Promise<TransactionListResult> {
  return (await getStore()).getTransactions(LOCAL_USER_ID, filters);
}

export async function createTransaction(
  input: unknown,
  options?: TransactionCallOptions,
): Promise<ActionResult> {
  return (await getStore()).createTransaction(input, options);
}

export async function updateTransaction(
  id: string,
  input: unknown,
  options?: TransactionCallOptions,
): Promise<ActionResult> {
  return (await getStore()).updateTransaction(id, input, options);
}

export async function deleteTransaction(id: string): Promise<ActionResult> {
  return (await getStore()).deleteTransaction(id);
}
