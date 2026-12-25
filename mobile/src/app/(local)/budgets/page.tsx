import { Suspense } from "react";
import { BudgetsView } from "@/components/views/BudgetsView";

export default function LocalBudgetsPage() {
  return (
    <Suspense>
      <BudgetsView />
    </Suspense>
  );
}
