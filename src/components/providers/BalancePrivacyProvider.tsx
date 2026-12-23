"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { setHideBalance } from "@/lib/actions";

interface BalancePrivacyValue {
  hidden: boolean;
  toggle: () => void;
}

const BalancePrivacyContext = createContext<BalancePrivacyValue>({
  hidden: false,
  toggle: () => {},
});

export function useBalancePrivacy() {
  return useContext(BalancePrivacyContext);
}

export function BalancePrivacyProvider({
  initialHidden,
  children,
}: {
  initialHidden: boolean;
  children: ReactNode;
}) {
  const [hidden, setHidden] = useState(initialHidden);
  const [, startTransition] = useTransition();

  // Settings changes arrive as a new server prop after router.refresh().
  useEffect(() => {
    setHidden(initialHidden);
  }, [initialHidden]);

  function toggle() {
    const next = !hidden;
    setHidden(next);
    startTransition(async () => {
      const result = await setHideBalance(next);
      if (!result.ok) setHidden(!next);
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
