import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getGoals } from "@/lib/data";
import { fa } from "@/lib/format";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { OpenModalButton } from "@/components/ui/OpenModalButton";
import { GoalCard } from "@/components/goals/GoalCard";

export const metadata: Metadata = {
  title: "اهداف مالی",
};

export default async function GoalsPage() {
  const { user, preferences } = await requireUser();
  const goals = await getGoals(user.id);
  const completed = goals.filter(
    (goal) => goal.status === "COMPLETED" || goal.savedAmount >= goal.targetAmount,
  ).length;
  const active = goals.filter((goal) => goal.status === "ACTIVE").length;

  return (
    <div>
      <PageHeader
        title="اهداف مالی"
        subtitle={
          goals.length === 0
            ? "هنوز هدفی نساخته‌ای"
            : `${fa(active)} هدف فعال • ${fa(completed)} تکمیل‌شده`
        }
        actions={
          <OpenModalButton state={{ kind: "goal" }}>
            <Plus />
            هدف جدید
          </OpenModalButton>
        }
      />

      {goals.length === 0 ? (
        <div className="card flat">
          <EmptyState
            icon="Target"
            title="اولین هدف مالی‌ات را بساز"
            description="هدفت را مشخص کن، مبلغ هدف را تعیین کن و هر بار پس‌اندازی که برایش کنار می‌گذاری ثبت کن تا پیشرفتت را ببینی."
            action={
              <OpenModalButton state={{ kind: "goal" }}>
                <Plus />
                ساخت اولین هدف
              </OpenModalButton>
            }
          />
        </div>
      ) : (
        <div className="grid-fill">
          {goals.map((goal) => (
            <GoalCard key={goal.id} goal={goal} currency={preferences.currency} />
          ))}
        </div>
      )}
    </div>
  );
}
