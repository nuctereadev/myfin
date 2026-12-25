import { Suspense } from "react";
import { DebtDetailView } from "@/components/views/DebtDetailView";

export default function LocalDebtDetailPage() {
  return (
    <Suspense>
      <DebtDetailView />
    </Suspense>
  );
}
