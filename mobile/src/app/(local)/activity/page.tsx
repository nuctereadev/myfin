import { Suspense } from "react";
import { ActivityView } from "@/components/views/ActivityView";

export default function LocalActivityPage() {
  return (
    <Suspense>
      <ActivityView />
    </Suspense>
  );
}
