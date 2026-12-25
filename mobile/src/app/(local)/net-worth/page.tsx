import { Suspense } from "react";
import { NetWorthView } from "@/components/views/NetWorthView";

export default function LocalNetWorthPage() {
  return (
    <Suspense>
      <NetWorthView />
    </Suspense>
  );
}
