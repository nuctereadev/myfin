import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { getInvestments } from "@/lib/data";
import { InvestmentsView } from "@/components/views/InvestmentsView";

export const metadata: Metadata = {
  title: "سرمایه‌گذاری",
};

export default async function InvestmentsPage() {
  const { user, preferences } = await requireUser();
  const data = await getInvestments(user.id);

  return (
    <InvestmentsView
      initialData={data}
      initialCurrency={preferences.currency}
    />
  );
}
