import { Suspense } from "react";
import { InvestmentsView } from "@/components/views/InvestmentsView";

export default function LocalInvestmentsPage() {
  return (
    <Suspense>
      <InvestmentsView />
    </Suspense>
  );
}
