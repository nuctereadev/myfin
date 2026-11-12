"use client";

import { Plus, Pencil, Trash2 } from "lucide-react";
import { useModal } from "@/components/modals/ModalProvider";
import { deleteGoal } from "@/lib/actions";
import { faPercent, formatJalali } from "@/lib/format";
import {
  currencyLabel,
  formatMoney,
  type Currency,
} from "@/lib/currency";
import { clampPercent } from "@/lib/finance";
import type { GoalDto } from "@/lib/data";

export function GoalCard({
  goal,
  currency,
}: {
  goal: GoalDto;
  currency: Currency;
}) {
  const { open } = useModal();
  const unit = currencyLabel(currency);
  const remaining = Math.max(0, goal.targetAmount - goal.savedAmount);
  const completed = goal.savedAmount >= goal.targetAmount;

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
                data: {
                  goalId: goal.id,
                  title: goal.title,
                  remaining,
                },
              })
            }
          >
            <Plus />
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
                  run: () => deleteGoal(goal.id),
                },
              })
            }
          >
            <Trash2 />
          </button>
        </div>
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
          {formatMoney(goal.savedAmount, currency)} /{" "}
          {formatMoney(goal.targetAmount, currency)} {unit}
        </span>
      </div>

      <div className="spread" style={{ marginTop: 10 }}>
        <small className="muted">
          {goal.targetDate
            ? `تاریخ هدف: ${formatJalali(goal.targetDate)}`
            : "بدون تاریخ هدف"}
        </small>
        <span className={`pill ${completed ? "g" : ""}`}>
          {completed
            ? "تکمیل شده"
            : `باقی‌مانده ${formatMoney(remaining, currency)}`}
        </span>
      </div>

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
    </article>
  );
}
