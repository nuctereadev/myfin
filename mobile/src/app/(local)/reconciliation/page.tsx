import { Suspense } from "react";
import { ReconciliationView } from "@/components/views/ReconciliationView";

export default function LocalReconciliationPage() {
  return (
    <Suspense>
      <ReconciliationView />
    </Suspense>
  );
}
