import { Suspense } from "react";
import { ProReportsView } from "@/components/views/ProReportsView";

export default function LocalProReportsPage() {
  return (
    <Suspense>
      <ProReportsView />
    </Suspense>
  );
}
