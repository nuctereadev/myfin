import { Suspense } from "react";
import { AccountView } from "@/components/views/AccountView";

export default function LocalAccountPage() {
  return (
    <Suspense>
      <AccountView />
    </Suspense>
  );
}
