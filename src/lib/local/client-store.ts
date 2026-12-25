import { getLocalDriver } from "./database-client";
import { notifyReferenceChanged, type ReferenceChange } from "./reference-events";
import { createLocalStore, type LocalStore } from "./store";
import type { LocalLicenseSnapshot } from "./entitlements";

type Listener = (scope: string) => void;
const listeners = new Set<Listener>();

let licenseProvider: (() => Promise<LocalLicenseSnapshot | null> | LocalLicenseSnapshot | null) | null =
  null;

export function setLocalLicenseProvider(
  provider: (() => Promise<LocalLicenseSnapshot | null> | LocalLicenseSnapshot | null) | null,
): void {
  licenseProvider = provider;
  emitLocalChange("license");
}

export function subscribeLocalStore(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitLocalChange(scope: string): void {
  for (const listener of Array.from(listeners)) {
    listener(scope);
  }
  const refScope: ReferenceChange =
    scope === "categories" ||
    scope === "wallets" ||
    scope === "settings" ||
    scope === "features" ||
    scope === "transactions"
      ? scope
      : "all";
  notifyReferenceChanged(refScope);
}

let storePromise: Promise<LocalStore> | null = null;

export async function getLocalClientStore(): Promise<LocalStore> {
  if (!storePromise) {
    storePromise = getLocalDriver()
      .then((driver) =>
        createLocalStore({
          driver,
          getLicense: () => (licenseProvider ? licenseProvider() : null),
          onChange: (scope) => emitLocalChange(scope),
        }),
      )
      .catch((error) => {
        storePromise = null;
        throw error;
      });
  }
  return storePromise;
}

export function resetLocalClientStoreCache(): void {
  storePromise = null;
}
