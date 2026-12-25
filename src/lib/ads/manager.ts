import { noopAdProvider } from "./noop-provider";
import type {
  AdDisplayDecision,
  AdPlacement,
  AdProvider,
  AdRequestContext,
  EvaluateAdInput,
} from "./types";

/**
 * Build-time kill switch: ads stay completely disabled for now with zero
 * third-party SDKs integrated.
 */
export const ADS_INFRASTRUCTURE_ACTIVE = false;

let activeProvider: AdProvider = noopAdProvider;

export function setAdProvider(provider: AdProvider): void {
  activeProvider = provider;
}

export function getAdProvider(): AdProvider {
  return activeProvider;
}

export function evaluateAdDecision(input: EvaluateAdInput): AdDisplayDecision {
  if (input.plan === "PRO") {
    return { allowed: false, reason: "pro_plan_ad_free" };
  }

  const infraActive = input.globalKillSwitchOff ?? ADS_INFRASTRUCTURE_ACTIVE;
  if (!infraActive) {
    return { allowed: false, reason: "ads_globally_disabled" };
  }

  if (!input.remoteConfig || !input.remoteConfig.enabled) {
    return { allowed: false, reason: "ads_globally_disabled" };
  }

  if (!input.remoteConfig.placements[input.placement]) {
    return { allowed: false, reason: "placement_disabled" };
  }

  const provider = input.provider ?? activeProvider;
  if (!provider.isAvailable()) {
    return { allowed: false, reason: "provider_unavailable" };
  }

  return { allowed: true, reason: "allowed" };
}

export function buildSafeAdContext(placement: AdPlacement): AdRequestContext {
  return {
    placement,
    locale: "fa",
  };
}
