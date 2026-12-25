import { Suspense } from "react";
import { ReportsView } from "@/components/views/ReportsView";

export default function LocalReportsPage() {
  return (
    <Suspense>
      <ReportsView />
    </Suspense>
  );
}
