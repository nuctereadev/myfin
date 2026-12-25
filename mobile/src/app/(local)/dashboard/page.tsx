import { Suspense } from "react";
import { DashboardView } from "@/components/views/DashboardView";

export default function LocalDashboardPage() {
  return (
    <Suspense>
      <DashboardView />
    </Suspense>
  );
}
