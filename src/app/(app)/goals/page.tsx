import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { getGoals } from "@/lib/data";
import { GoalsView } from "@/components/views/GoalsView";

export const metadata: Metadata = {
  title: "اهداف مالی",
};

export default async function GoalsPage() {
  const { user, preferences } = await requireUser();
  const goals = await getGoals(user.id);

  return (
    <GoalsView
      initialGoals={goals}
      initialCurrency={preferences.currency}
    />
  );
}
