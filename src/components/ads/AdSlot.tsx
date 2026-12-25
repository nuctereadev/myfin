"use client";

import { useEffect } from "react";
import { buildSafeAdContext, evaluateAdDecision, getAdProvider } from "@/lib/ads/manager";
import type { AdPlacement } from "@/lib/ads/types";
import type { PlanName } from "@/lib/plan-defs";

/**
 * Config-driven ad placement slot. Returns null while ads remain disabled
 * globally or whenever the active user has PRO status.
 */
export function AdSlot({
  placement,
  plan,
  remoteAdsConfig,
}: {
  placement: AdPlacement;
  plan: PlanName;
  remoteAdsConfig?: {
    enabled: boolean;
    placements: Record<AdPlacement, boolean>;
  } | null;
}) {
  const decision = evaluateAdDecision({
    placement,
    plan,
    remoteConfig: remoteAdsConfig ?? null,
  });

  useEffect(() => {
    if (!decision.allowed) return;
    const provider = getAdProvider();
    void provider.requestBanner(buildSafeAdContext(placement));
  }, [decision.allowed, placement]);

  if (!decision.allowed) return null;

  return <div className="myfin-ad-slot" data-placement={placement} />;
}
