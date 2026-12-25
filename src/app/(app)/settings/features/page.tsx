import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { getFeaturePreferences } from "@/lib/features";
import { FeaturesView } from "@/components/views/FeaturesView";

export const metadata: Metadata = {
  title: "مدیریت امکانات",
};

export default async function FeatureManagementPage() {
  const { user } = await requireUser();
  const { entitlements } = await getEntitlements(user.id, user.role);
  // Feature Management is a Pro-exclusive capability.
  if (entitlements.plan !== "PRO") redirect("/settings");
  const preferences = await getFeaturePreferences(user.id, entitlements.plan);

  return <FeaturesView initialPreferences={preferences} />;
}
