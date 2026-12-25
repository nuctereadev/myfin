import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { getBudgets } from "@/lib/data";
import { BudgetsView } from "@/components/views/BudgetsView";

export const metadata: Metadata = {
  title: "بودجه‌بندی",
};

export default async function BudgetsPage() {
  const { user, preferences } = await requireUser();
  const data = await getBudgets(user.id);

  return (
    <BudgetsView
      initialData={data}
      initialCurrency={preferences.currency}
    />
  );
}
