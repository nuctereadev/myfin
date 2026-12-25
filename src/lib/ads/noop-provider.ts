import type { AdProvider, AdRequestContext } from "./types";

/**
 * Default no-op ad provider: keeps zero third-party ad SDKs installed and
 * guarantees no network ad requests occur while ads remain disabled.
 */
export class NoopAdProvider implements AdProvider {
  readonly id = "noop";

  isAvailable(): boolean {
    return false;
  }

  async requestBanner(_context: AdRequestContext): Promise<{ rendered: boolean }> {
    return { rendered: false };
  }

  async requestInterstitial(_context: AdRequestContext): Promise<{ shown: boolean }> {
    return { shown: false };
  }
}

export const noopAdProvider = new NoopAdProvider();
