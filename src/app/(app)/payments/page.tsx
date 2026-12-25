import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/lib/session";
import { getPayments } from "@/lib/data";
import { PaymentsView } from "@/components/views/PaymentsView";

export const metadata: Metadata = {
  title: "پرداخت‌ها",
};

export default async function PaymentsPage() {
  const { user, preferences } = await requireUser();
  const payments = await getPayments(user.id);

  return (
    <Suspense>
      <PaymentsView
        initialPayments={payments}
        initialCurrency={preferences.currency}
      />
    </Suspense>
  );
}
