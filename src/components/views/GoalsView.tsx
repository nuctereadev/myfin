"use client";

import { Plus } from "lucide-react";
import { useAdapterQuery } from "@/lib/local/use-local-query";
import { getLocalClientStore } from "@/lib/local/client-store";
import type { GoalDto } from "@/lib/types";
import type { Currency } from "@/lib/currency";
import { fa } from "@/lib/format";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { OpenModalButton } from "@/components/ui/OpenModalButton";
import { GoalCard } from "@/components/goals/GoalCard";

export function GoalsView({
  initialGoals,
  initialCurrency,
}: {
  initialGoals?: GoalDto[];
  initialCurrency?: Currency;
} = {}) {
  const { data: state, error, loading } = useAdapterQuery(
    initialGoals && initialCurrency
      ? { goals: initialGoals, currency: initialCurrency }
      : undefined,
    async () => {
      const store = await getLocalClientStore();
      const [goals, settings] = await Promise.all([
        store.goals.list(),
        store.settings.getSettings(),
      ]);
      return {
        goals: goals as GoalDto[],
        currency: settings.currency,
      };
    },
    [],
  );

  if (error) {
    return (
      <div className="card flat" style={{ padding: 16 }}>
        <p className="muted">{error}</p>
      </div>
    );
  }
  if (loading || !state) return null;

  const { goals, currency } = state;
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
            <GoalCard key={goal.id} goal={goal} currency={currency} />
          ))}
        </div>
      )}
    </div>
  );
}
