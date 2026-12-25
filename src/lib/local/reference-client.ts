import type { ActionResult } from "@/lib/validations";
import { getLocalDriver } from "./database-client";
import { createLocalReferenceStore, type LocalReferenceStore } from "./reference-store";

export { notifyReferenceChanged, subscribeReferenceChanges, type ReferenceChange } from "./reference-events";
export type { LocalReferenceSnapshot } from "./reference";

let clientPromise: Promise<LocalReferenceStore> | null = null;

/** Opens the native local database and loads the first reference snapshot. */
export function getLocalReferenceClient(): Promise<LocalReferenceStore> {
  if (!clientPromise) {
    clientPromise = getLocalDriver()
      .then(async (driver) => {
        const store = createLocalReferenceStore({ driver });
        await store.refresh();
        return store;
      })
      .catch((error) => {
        clientPromise = null;
        throw error;
      });
  }
  return clientPromise;
}

/** Local replacement for the setHideBalance server action. */
export async function setLocalHideBalanceAction(hidden: boolean): Promise<ActionResult> {
  try {
    const store = await getLocalReferenceClient();
    await store.setHideBalance(hidden);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "ذخیره تنظیمات ممکن نشد",
    };
  }
}
