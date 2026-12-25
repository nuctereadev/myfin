import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { BillingView } from "@/components/views/BillingView";

export const metadata: Metadata = {
  title: "اشتراک من",
};

export default async function BillingPage() {
  const { user } = await requireUser();
  const { subscription } = await getEntitlements(user.id, user.role);
  const isPro = subscription?.plan === "PRO";
  const planName = subscription?.plan ?? "FREE";

  return (
    <BillingView
      initialState={{
        planName,
        isPro,
        userRole: user.role,
        endsAt: subscription?.endsAt ? subscription.endsAt.toISOString() : null,
      }}
    />
  );
}
