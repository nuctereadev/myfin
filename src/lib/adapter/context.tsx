"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { DataAdapter } from "./types";

const DataAdapterContext = createContext<DataAdapter | null>(null);

export function DataAdapterProvider({
  adapter,
  children,
}: {
  adapter: DataAdapter;
  children: ReactNode;
}) {
  return (
    <DataAdapterContext.Provider value={adapter}>
      {children}
    </DataAdapterContext.Provider>
  );
}

export function useDataAdapter(): DataAdapter {
  const value = useContext(DataAdapterContext);
  if (!value) {
    throw new Error("useDataAdapter must be used inside DataAdapterProvider");
  }
  return value;
}
