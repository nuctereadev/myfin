import { Suspense } from "react";
import { DebtsView } from "@/components/views/DebtsView";

export default function LocalDebtsPage() {
  return (
    <Suspense>
      <DebtsView />
    </Suspense>
  );
}
