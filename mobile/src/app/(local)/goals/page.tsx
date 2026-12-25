import { Suspense } from "react";
import { GoalsView } from "@/components/views/GoalsView";

export default function LocalGoalsPage() {
  return (
    <Suspense>
      <GoalsView />
    </Suspense>
  );
}
