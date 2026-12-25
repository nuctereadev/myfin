"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useTransition,
  type ReactNode,
} from "react";

interface BalancePrivacyValue {
  hidden: boolean;
  toggle: () => void;
}

export interface BalancePersistResult {
  ok: boolean;
  error?: string;
}

export type BalancePersist = (
  next: boolean,
) => Promise<BalancePersistResult | void> | BalancePersistResult | void;

const BalancePrivacyContext = createContext<BalancePrivacyValue>({
  hidden: false,
  toggle: () => {},
});

export function useBalancePrivacy() {
  return useContext(BalancePrivacyContext);
}

export function BalancePrivacyProvider({
  initialHidden,
  persist,
  children,
}: {
  initialHidden: boolean;
  /** Optional writer; server layout injects the action, local layout SQLite. */
  persist?: BalancePersist;
  children: ReactNode;
}) {
  const [hidden, setHidden] = useState(initialHidden);
  const [, startTransition] = useTransition();

  // Reference updates (server props or local store) arrive as a new prop.
  useEffect(() => {
    setHidden(initialHidden);
  }, [initialHidden]);

  function toggle() {
    const next = !hidden;
    setHidden(next);
    if (!persist) return;
    startTransition(async () => {
      try {
        const result = await persist(next);
        if (result && typeof result === "object" && result.ok === false) {
          setHidden(!next);
        }
      } catch {
        setHidden(!next);
      }
    });
  }

  return (
    <BalancePrivacyContext.Provider value={{ hidden, toggle }}>
      {children}
    </BalancePrivacyContext.Provider>
  );
}

/** Adds the dashboard-wide blur class when balance privacy is on. */
export function PrivacyScope({ children }: { children: ReactNode }) {
  const { hidden } = useBalancePrivacy();
  return <div className={hidden ? "privacy-on" : undefined}>{children}</div>;
}
