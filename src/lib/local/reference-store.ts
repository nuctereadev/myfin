import { notifyReferenceChanged, subscribeReferenceChanges } from "./reference-events";
import {
  getLocalReferenceSnapshot,
  setLocalHideBalance,
  type LocalReferenceOptions,
  type LocalReferenceSnapshot,
} from "./reference";
import type { SqlDriver } from "./types";

export interface LocalReferenceStore {
  getSnapshot(): LocalReferenceSnapshot | null;
  refresh(): Promise<LocalReferenceSnapshot>;
  subscribe(listener: () => void): () => void;
  setHideBalance(hidden: boolean): Promise<LocalReferenceSnapshot>;
  dispose(): void;
}

export interface LocalReferenceStoreOptions extends LocalReferenceOptions {
  driver: SqlDriver;
  now?: Date;
}

/**
 * Live local reference store: reloads categories, wallets, settings, features
 * and notifications whenever a reference or transaction event fires.
 */
export function createLocalReferenceStore(
  options: LocalReferenceStoreOptions,
): LocalReferenceStore {
  const { driver } = options;
  let snapshot: LocalReferenceSnapshot | null = null;
  let disposed = false;
  const listeners = new Set<() => void>();

  async function refresh(): Promise<LocalReferenceSnapshot> {
    const next = await getLocalReferenceSnapshot(driver, options);
    if (!disposed) {
      snapshot = next;
      for (const listener of Array.from(listeners)) listener();
    }
    return next;
  }

  const unsubscribeEvents = subscribeReferenceChanges(() => {
    if (!disposed) void refresh().catch(() => undefined);
  });

  return {
    getSnapshot: () => snapshot,
    refresh,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async setHideBalance(hidden: boolean) {
      await setLocalHideBalance(driver, hidden, {
        userId: options.userId,
        now: options.now,
      });
      const next = await refresh();
      notifyReferenceChanged("settings");
      return next;
    },
    dispose() {
      disposed = true;
      unsubscribeEvents();
      listeners.clear();
    },
  };
}
