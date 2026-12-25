import { openLocalDatabase } from "./database";
import { createNativeSqlDriver } from "./driver.native";
import type { SqlDriver } from "./types";

let opening: Promise<SqlDriver> | null = null;

/**
 * Opens the on-device SQLCipher database once per app session. Only the
 * native Android plugin knows the passphrase; this runs on the client side
 * inside the Capacitor WebView.
 */
export function getLocalDriver(): Promise<SqlDriver> {
  if (!opening) {
    opening = (async () => {
      const driver = createNativeSqlDriver();
      const db = await openLocalDatabase({ driver });
      return db.driver;
    })().catch((error) => {
      opening = null;
      throw error;
    });
  }
  return opening;
}

/** Test hook: forget the cached connection promise. */
export function resetLocalDriverCache(): void {
  opening = null;
}
