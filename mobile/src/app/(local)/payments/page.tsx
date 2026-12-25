import { Suspense } from "react";
import { PaymentsView } from "@/components/views/PaymentsView";

export default function LocalPaymentsPage() {
  return (
    <Suspense>
      <PaymentsView />
    </Suspense>
  );
}
