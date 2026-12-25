import type { PlanName } from "@/lib/plan-defs";

export type AdPlacement =
  | "dashboardBanner"
  | "reportsInterstitial"
  | "settingsBanner";

/**
 * Strictly non-financial request context passed to future AdProviders.
 * Never includes amounts, transactions, wallets, balances, debts, or emails.
 */
export interface AdRequestContext {
  placement: AdPlacement;
  locale: "fa";
}

export interface AdDisplayDecision {
  allowed: boolean;
  reason:
    | "ads_globally_disabled"
    | "pro_plan_ad_free"
    | "placement_disabled"
    | "provider_unavailable"
    | "allowed";
}

export interface AdProvider {
  readonly id: string;
  isAvailable(): boolean;
  requestBanner(context: AdRequestContext): Promise<{ rendered: boolean }>;
  requestInterstitial(context: AdRequestContext): Promise<{ shown: boolean }>;
}

export interface EvaluateAdInput {
  placement: AdPlacement;
  plan: PlanName;
  globalKillSwitchOff?: boolean;
  remoteConfig?: {
    enabled: boolean;
    placements: Record<AdPlacement, boolean>;
  } | null;
  provider?: AdProvider;
}
