/** Local reference-data change events (framework-free, no native imports). */
export type ReferenceChange =
  | "all"
  | "categories"
  | "wallets"
  | "settings"
  | "features"
  | "transactions";

type Listener = (change: ReferenceChange) => void;

const listeners = new Set<Listener>();

/** Subscribe to local category/wallet/settings/feature changes. */
export function subscribeReferenceChanges(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Called after any local reference write (or after a transaction write). */
export function notifyReferenceChanged(change: ReferenceChange = "all"): void {
  for (const listener of Array.from(listeners)) listener(change);
}
