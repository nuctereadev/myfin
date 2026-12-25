"use client";

import { useMemo, type ReactNode } from "react";
import {
  createTransaction,
  deleteTransaction,
  getTransactions,
  subscribeTransactions,
  updateTransaction,
} from "@/lib/local/transaction-client";
import { DataAdapterProvider } from "./context";
import type { DataAdapter } from "./types";

/**
 * Local data adapter: executes reads and writes against on-device encrypted
 * SQLite and pushes live updates through in-memory subscriptions.
 * Never imports Prisma, Better Auth, or Server Actions.
 */
export function LocalAdapterProvider({ children }: { children: ReactNode }) {
  const adapter = useMemo<DataAdapter>(
    () => ({
      mode: "local",
      transactions: {
        list: (filters) => getTransactions(filters),
        subscribe: (listener) => subscribeTransactions(listener),
        create: (input, options) => createTransaction(input, options),
        update: (id, input, options) => updateTransaction(id, input, options),
        remove: (id) => deleteTransaction(id),
      },
    }),
    [],
  );

  return <DataAdapterProvider adapter={adapter}>{children}</DataAdapterProvider>;
}
