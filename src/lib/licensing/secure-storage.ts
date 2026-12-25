import { Capacitor } from "@capacitor/core";
import { MyFinDb } from "@/lib/local/driver.native";

export interface SecureVaultBackend {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  clearNamespace(prefix: string): Promise<void>;
}

const memoryVault = new Map<string, string>();
let backendOverride: SecureVaultBackend | null = null;

function createNativeSecureVault(): SecureVaultBackend {
  return {
    async getItem(key) {
      const res = await MyFinDb.getSecureItem({ key });
      return res?.value ?? null;
    },
    async setItem(key, value) {
      await MyFinDb.setSecureItem({ key, value });
    },
    async removeItem(key) {
      await MyFinDb.removeSecureItem({ key });
    },
    async clearNamespace(prefix) {
      await MyFinDb.clearSecureNamespace({ prefix });
    },
  };
}

function createMemorySecureVault(): SecureVaultBackend {
  return {
    async getItem(key) {
      return memoryVault.get(key) ?? null;
    },
    async setItem(key, value) {
      memoryVault.set(key, value);
    },
    async removeItem(key) {
      memoryVault.delete(key);
    },
    async clearNamespace(prefix) {
      for (const existingKey of Array.from(memoryVault.keys())) {
        if (existingKey.startsWith(prefix)) {
          memoryVault.delete(existingKey);
        }
      }
    },
  };
}

const memoryFallback = createMemorySecureVault();
const nativeVault = createNativeSecureVault();

/**
 * Hardware-backed secure storage on Android (AndroidKeyStore AES-256-GCM via
 * MyFinDbPlugin) and volatile memory vault in non-native/test contexts.
 * NEVER falls back to window.localStorage for tokens, sessions, or licenses.
 */
export const secureStorage: SecureVaultBackend = {
  async getItem(key) {
    if (backendOverride) return backendOverride.getItem(key);
    if (Capacitor.isNativePlatform()) {
      return nativeVault.getItem(key);
    }
    return memoryFallback.getItem(key);
  },
  async setItem(key, value) {
    if (backendOverride) return backendOverride.setItem(key, value);
    if (Capacitor.isNativePlatform()) {
      return nativeVault.setItem(key, value);
    }
    return memoryFallback.setItem(key, value);
  },
  async removeItem(key) {
    if (backendOverride) return backendOverride.removeItem(key);
    if (Capacitor.isNativePlatform()) {
      return nativeVault.removeItem(key);
    }
    return memoryFallback.removeItem(key);
  },
  async clearNamespace(prefix) {
    if (backendOverride) return backendOverride.clearNamespace(prefix);
    if (Capacitor.isNativePlatform()) {
      return nativeVault.clearNamespace(prefix);
    }
    return memoryFallback.clearNamespace(prefix);
  },
};

export function createInMemorySecureVault(): SecureVaultBackend {
  const store = new Map<string, string>();
  return {
    async getItem(key) {
      return store.get(key) ?? null;
    },
    async setItem(key, value) {
      store.set(key, value);
    },
    async removeItem(key) {
      store.delete(key);
    },
    async clearNamespace(prefix) {
      for (const k of Array.from(store.keys())) {
        if (k.startsWith(prefix)) store.delete(k);
      }
    },
  };
}

/** Test hook: inject a deterministic secure storage backend. */
export function setSecureVaultBackendForTests(backend: SecureVaultBackend | null): void {
  backendOverride = backend;
}

/** Test hook: reset in-memory secure storage state cleanly. */
export function resetSecureVaultForTests(): void {
  backendOverride = null;
  memoryVault.clear();
}
