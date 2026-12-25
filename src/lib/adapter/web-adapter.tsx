"use client";

import { useMemo, type ReactNode } from "react";
import {
  createTransaction,
  deleteTransaction,
  updateTransaction,
} from "@/lib/actions";
import { DataAdapterProvider } from "./context";
import type { DataAdapter } from "./types";

/**
 * Web data adapter: executes mutations through Next.js Server Actions backed
 * by Prisma/PostgreSQL and refreshes Server Components via router.refresh().
 * Never imports local SQLite or Capacitor modules.
 */
export function WebAdapterProvider({ children }: { children: ReactNode }) {
  const adapter = useMemo<DataAdapter>(
    () => ({
      mode: "web",
      transactions: {
        list: async () => {
          throw new Error(
            "Web transactions list is loaded on the server via Server Components",
          );
        },
        subscribe: () => () => {},
        create: (input) => createTransaction(input),
        update: (id, input) => updateTransaction(id, input),
        remove: (id) => deleteTransaction(id),
      },
    }),
    [],
  );

  return <DataAdapterProvider adapter={adapter}>{children}</DataAdapterProvider>;
}
