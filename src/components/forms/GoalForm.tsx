"use client";

import { useState, useTransition } from "react";
import { createGoal, updateGoal } from "@/lib/actions";
import { GOAL_COLORS } from "@/lib/constants";
import { toDisplayInput, toStorageAmount, type Currency } from "@/lib/currency";
import { parseAmountInput } from "@/lib/validations";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { DateHint, FormAlert, amountLabel } from "./formUtils";
import type { GoalFormData } from "@/components/modals/types";

export function GoalForm({
  initial,
  currency,
  onDone,
}: {
  initial?: GoalFormData;
  currency: Currency;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [title, setTitle] = useState(initial?.title ?? "");
  const [targetAmount, setTargetAmount] = useState(
    initial ? toDisplayInput(initial.targetAmount, currency) : "",
  );
  const [targetDate, setTargetDate] = useState(initial?.targetDate ?? "");
  const [color, setColor] = useState(initial?.color ?? GOAL_COLORS[0]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});

    const payload = {
      title,
      targetAmount: toStorageAmount(parseAmountInput(targetAmount), currency),
      targetDate: targetDate || undefined,
      color,
    };

    startTransition(async () => {
      const result = initial
        ? await updateGoal(initial.id, payload)
        : await createGoal(payload);

      if (result.ok) {
        toast(initial ? "هدف ویرایش شد" : "هدف مالی ثبت شد");
        onDone();
        return;
      }
      setError(result.error);
      setErrors(result.fieldErrors ?? {});
    });
  }

  return (
    <form onSubmit={submit} noValidate>
      <Field label="نام هدف" htmlFor="goal-title" error={errors.title}>
        <input
          id="goal-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="مثلاً خرید خانه"
          autoComplete="off"
        />
      </Field>

      <Field
        label={amountLabel(currency)}
        htmlFor="goal-target"
        error={errors.targetAmount}
      >
        <input
          id="goal-target"
          value={targetAmount}
          onChange={(event) => setTargetAmount(event.target.value)}
          inputMode="numeric"
          placeholder="۰"
          dir="ltr"
          style={{ textAlign: "end" }}
        />
      </Field>

      <Field
        label="تاریخ هدف (اختیاری)"
        htmlFor="goal-date"
        error={errors.targetDate}
        hint={targetDate ? <DateHint value={targetDate} /> : "می‌توانید خالی بگذارید"}
      >
        <input
          id="goal-date"
          type="date"
          value={targetDate}
          onChange={(event) => setTargetDate(event.target.value)}
        />
      </Field>

      <Field label="رنگ هدف">
        <div style={{ display: "flex", gap: 8, paddingTop: 4 }}>
          {GOAL_COLORS.map((item) => (
            <button
              key={item}
              type="button"
              aria-label={`رنگ ${item}`}
              aria-pressed={color === item}
              onClick={() => setColor(item)}
              style={{
                width: 28,
                height: 28,
                borderRadius: "50%",
                background: item,
                boxShadow:
                  color === item ? `0 0 0 3px #fff, 0 0 0 5px ${item}` : "none",
              }}
            />
          ))}
        </div>
      </Field>

      <FormAlert message={error} />

      <button type="submit" className="btn" disabled={pending}>
        {pending ? <span className="spinner" /> : null}
        {initial ? "ذخیره تغییرات" : "ثبت هدف"}
      </button>
    </form>
  );
}
