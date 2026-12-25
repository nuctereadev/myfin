"use client";

import { useTransition } from "react";
import { Check, Minus, Pause, Pencil, Plus, Trash2 } from "lucide-react";
import { useModal } from "@/components/modals/ModalContext";
import { useToast } from "@/components/providers/ToastProvider";
import { useDataAdapter } from "@/lib/adapter/context";
import { fa, faPercent, formatJalali } from "@/lib/format";
import { currencyLabel, formatMoney, type Currency } from "@/lib/currency";
import { clampPercent } from "@/lib/finance";
import type { LocalGoalDto as GoalDto } from "@/lib/local/goals";

const STATUS_LABEL: Record<GoalDto["status"], string> = {
  ACTIVE: "فعال",
  COMPLETED: "تکمیل‌شده",
  PAUSED: "متوقف",
  ARCHIVED: "بایگانی",
};

const PRIORITY_LABEL: Record<number, string> = {
  1: "اولویت بالا",
  2: "اولویت متوسط",
  3: "اولویت پایین",
};

export function GoalCard({
  goal,
  currency,
}: {
  goal: GoalDto;
  currency: Currency;
}) {
  const { open } = useModal();
  const { toast } = useToast();
  const adapter = useDataAdapter();
  const [pending, startTransition] = useTransition();
  const unit = currencyLabel(currency);
  const remaining = Math.max(0, goal.targetAmount - goal.savedAmount);
  const completed = goal.savedAmount >= goal.targetAmount || goal.status === "COMPLETED";
  const monthsLeft =
    goal.monthlyTarget && goal.monthlyTarget > 0 && remaining > 0
      ? Math.ceil(remaining / goal.monthlyTarget)
      : null;

  function changeStatus(status: GoalDto["status"]) {
    startTransition(async () => {
      const result = await adapter.goals.setStatus({ id: goal.id, status });
      if (result.ok) adapter.refresh();
      toast(result.ok ? "وضعیت هدف به‌روزرسانی شد" : result.error, result.ok ? "success" : "error");
    });
  }

  return (
    <article className="card gc">
      <div className="spread">
        <h3>{goal.title}</h3>
        <div className="tacts">
          <button
            type="button"
            className="tact"
            title="ثبت پس‌انداز"
            aria-label="ثبت پس‌انداز"
            onClick={() =>
              open({
                kind: "fund",
                data: { goalId: goal.id, title: goal.title, remaining },
              })
            }
          >
            <Plus />
          </button>
          {goal.savedAmount > 0 ? (
            <button
              type="button"
              className="tact"
              title="برداشت از هدف"
              aria-label="برداشت از هدف"
              onClick={() =>
                open({
                  kind: "withdraw",
                  data: {
                    goalId: goal.id,
                    title: goal.title,
                    remaining,
                    saved: goal.savedAmount,
                  },
                })
              }
            >
              <Minus />
            </button>
          ) : null}
          <button
            type="button"
            className="tact"
            title={goal.status === "PAUSED" ? "فعال‌سازی هدف" : "توقف هدف"}
            aria-label="تغییر وضعیت هدف"
            disabled={pending}
            onClick={() =>
              changeStatus(goal.status === "PAUSED" ? "ACTIVE" : "PAUSED")
            }
          >
            {goal.status === "PAUSED" ? <Check /> : <Pause />}
          </button>
          <button
            type="button"
            className="tact"
            title="ویرایش هدف"
            aria-label="ویرایش هدف"
            onClick={() =>
              open({
                kind: "goal",
                data: {
                  id: goal.id,
                  title: goal.title,
                  targetAmount: goal.targetAmount,
                  targetDate: goal.targetDate
                    ? new Date(goal.targetDate).toISOString().slice(0, 10)
                    : null,
                  color: goal.color,
                  monthlyTarget: goal.monthlyTarget,
                  priority: goal.priority,
                  description: goal.description,
                },
              })
            }
          >
            <Pencil />
          </button>
          <button
            type="button"
            className="tact del"
            title="حذف هدف"
            aria-label="حذف هدف"
            onClick={() =>
              open({
                kind: "delete",
                data: {
                  title: "حذف هدف",
                  message: `هدف «${goal.title}» حذف شود؟ مبالغ پس‌انداز ثبت‌شده برای این هدف از بین می‌رود.`,
                  run: () => adapter.goals.remove(goal.id),
                  local: adapter.mode === "local",
                },
              })
            }
          >
            <Trash2 />
          </button>
        </div>
      </div>

      <div className="row" style={{ gap: 6, marginTop: 4, flexWrap: "wrap" }}>
        <span className={`pill ${completed ? "g" : goal.status === "PAUSED" ? "n" : "b"}`}>
          {STATUS_LABEL[goal.status]}
        </span>
        <span className="pill n">{PRIORITY_LABEL[goal.priority] ?? "اولویت متوسط"}</span>
        {goal.monthlyTarget ? (
          <span className="pill">
            ماهانه {formatMoney(goal.monthlyTarget, currency)} {unit}
          </span>
        ) : null}
      </div>

      <div
        className="bar"
        style={{
          ["--c" as string]: goal.color,
          ["--bc" as string]: goal.color,
          marginTop: 14,
        }}
      >
        <i style={{ ["--w" as string]: `${clampPercent(goal.progress)}%` }} />
      </div>

      <div className="gm">
        <span>{faPercent(goal.progress)}</span>
        <span>
          {formatMoney(goal.savedAmount, currency)} / {formatMoney(goal.targetAmount, currency)}{" "}
          {unit}
        </span>
      </div>

      <div className="spread" style={{ marginTop: 10 }}>
        <small className="muted">
          {goal.targetDate ? `تاریخ هدف: ${formatJalali(goal.targetDate)}` : "بدون تاریخ هدف"}
        </small>
        <span className={`pill ${completed ? "g" : ""}`}>
          {completed ? "تکمیل شده" : `باقی‌مانده ${formatMoney(remaining, currency)}`}
        </span>
      </div>

      {monthsLeft ? (
        <small className="muted" style={{ display: "block", marginTop: 6 }}>
          با این پس‌انداز ماهانه، حدود {fa(monthsLeft)} ماه تا هدف باقی است.
        </small>
      ) : null}

      {goal.description ? (
        <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
          {goal.description}
        </p>
      ) : null}

      {goal.contributions.length > 0 ? (
        <div style={{ marginTop: 10 }}>
          <small className="muted">آخرین مشارکت‌ها</small>
          <ul className="list" style={{ marginTop: 6 }}>
            {goal.contributions.slice(0, 3).map((contribution) => (
              <li className="row" key={contribution.id}>
                <small>
                  {contribution.direction === "DEPOSIT" ? "واریز" : "برداشت"} —{" "}
                  {formatJalali(contribution.date)}
                </small>
                <b className={contribution.direction === "DEPOSIT" ? "pos" : "neg"}>
                  {contribution.direction === "DEPOSIT" ? "+" : "−"}
                  {formatMoney(contribution.amount, currency)}
                </b>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {!completed ? (
        <button
          type="button"
          className="btn sm ghost"
          style={{ width: "100%", marginTop: 12 }}
          onClick={() =>
            open({
              kind: "fund",
              data: { goalId: goal.id, title: goal.title, remaining },
            })
          }
        >
          ثبت پس‌انداز
        </button>
      ) : null}
    </article>
  );
}
