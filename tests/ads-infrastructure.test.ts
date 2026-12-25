import { describe, expect, it } from "vitest";
import {
  ADS_INFRASTRUCTURE_ACTIVE,
  buildSafeAdContext,
  evaluateAdDecision,
  noopAdProvider,
  type AdProvider,
  type AdRequestContext,
} from "@/lib/ads";

describe("Phase 7 AdProvider infrastructure (disabled by default)", () => {
  it("keeps ads disabled globally by default and uses NoopAdProvider", async () => {
    expect(ADS_INFRASTRUCTURE_ACTIVE).toBe(false);
    expect(noopAdProvider.isAvailable()).toBe(false);
    expect(
      await noopAdProvider.requestBanner(buildSafeAdContext("dashboardBanner")),
    ).toEqual({ rendered: false });

    const decision = evaluateAdDecision({
      placement: "dashboardBanner",
      plan: "FREE",
      remoteConfig: {
        enabled: true,
        placements: {
          dashboardBanner: true,
          reportsInterstitial: true,
          settingsBanner: true,
        },
      },
    });
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toBe("ads_globally_disabled");
  });

  it("never shows ads to PRO users even when remote config and a provider allow ads", () => {
    const mockProvider: AdProvider = {
      id: "mock",
      isAvailable: () => true,
      requestBanner: async () => ({ rendered: true }),
      requestInterstitial: async () => ({ shown: true }),
    };

    const proDecision = evaluateAdDecision({
      placement: "dashboardBanner",
      plan: "PRO",
      globalKillSwitchOff: true,
      remoteConfig: {
        enabled: true,
        placements: {
          dashboardBanner: true,
          reportsInterstitial: true,
          settingsBanner: true,
        },
      },
      provider: mockProvider,
    });
    expect(proDecision.allowed).toBe(false);
    expect(proDecision.reason).toBe("pro_plan_ad_free");
  });

  it("enforces per-placement flags and never includes financial fields in ad context", async () => {
    const captured: AdRequestContext[] = [];
    const spyProvider: AdProvider = {
      id: "spy",
      isAvailable: () => true,
      requestBanner: async (ctx) => {
        captured.push(ctx);
        return { rendered: true };
      },
      requestInterstitial: async (ctx) => {
        captured.push(ctx);
        return { shown: true };
      },
    };

    const offPlacement = evaluateAdDecision({
      placement: "settingsBanner",
      plan: "FREE",
      globalKillSwitchOff: true,
      remoteConfig: {
        enabled: true,
        placements: {
          dashboardBanner: true,
          reportsInterstitial: false,
          settingsBanner: false,
        },
      },
      provider: spyProvider,
    });
    expect(offPlacement.allowed).toBe(false);
    expect(offPlacement.reason).toBe("placement_disabled");

    const allowed = evaluateAdDecision({
      placement: "dashboardBanner",
      plan: "FREE",
      globalKillSwitchOff: true,
      remoteConfig: {
        enabled: true,
        placements: {
          dashboardBanner: true,
          reportsInterstitial: false,
          settingsBanner: false,
        },
      },
      provider: spyProvider,
    });
    expect(allowed.allowed).toBe(true);

    const ctx = buildSafeAdContext("dashboardBanner");
    await spyProvider.requestBanner(ctx);
    expect(Object.keys(captured[0]!)).toEqual(["placement", "locale"]);
  });
});
