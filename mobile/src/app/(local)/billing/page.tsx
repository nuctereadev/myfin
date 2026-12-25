import { Suspense } from "react";
import { BillingView } from "@/components/views/BillingView";

export default function LocalBillingPage() {
  return (
    <Suspense>
      <BillingView />
    </Suspense>
  );
}
