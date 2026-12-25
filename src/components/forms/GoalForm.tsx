"use client";

import { useState, useTransition } from "react";
import { useDataAdapter } from "@/lib/adapter/context";
import { GOAL_COLORS } from "@/lib/constants";
import { toDisplayInput, toStorageAmount, type Currency } from "@/lib/currency";
import { parseAmountInput } from "@/lib/validations";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { AmountInput } from "@/components/ui/AmountInput";
import { JalaliDateInput } from "@/components/ui/JalaliDateInput";
import { FormAlert, amountLabel } from "./formUtils";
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
  const adapter = useDataAdapter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [title, setTitle] = useState(initial?.title ?? "");
  const [targetAmount, setTargetAmount] = useState(
    initial ? toDisplayInput(initial.targetAmount, currency) : "",
  );
  const [targetDate, setTargetDate] = useState(initial?.targetDate ?? "");
  const [color, setColor] = useState(initial?.color ?? GOAL_COLORS[0]);
  const [monthlyTarget, setMonthlyTarget] = useState(
    initial?.monthlyTarget ? toDisplayInput(initial.monthlyTarget, currency) : "",
  );
  const [priority, setPriority] = useState(initial?.priority ?? 2);
  const [description, setDescription] = useState(initial?.description ?? "");

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});

    const payload = {
      title,
      targetAmount: toStorageAmount(parseAmountInput(targetAmount), currency),
      targetDate: targetDate || undefined,
      color,
      monthlyTarget: monthlyTarget
        ? toStorageAmount(parseAmountInput(monthlyTarget), currency)
        : undefined,
      priority,
      description,
    };

    startTransition(async () => {
      const result = initial
        ? await adapter.goals.update(initial.id, payload)
        : await adapter.goals.create(payload);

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
        <AmountInput
          id="goal-target"
          value={targetAmount}
          onChange={setTargetAmount}
        />
      </Field>

      <Field label="تاریخ هدف (اختیاری)" htmlFor="goal-date" error={errors.targetDate}>
        <JalaliDateInput
          id="goal-date"
          value={targetDate}
          onChange={setTargetDate}
          allowClear
          placeholder="بدون تاریخ هدف"
        />
      </Field>

      <Field
        label="پس‌انداز ماهانه هدف (اختیاری)"
        htmlFor="goal-monthly"
        error={errors.monthlyTarget}
        hint="برای تخمین زمان رسیدن به هدف استفاده می‌شود."
      >
        <AmountInput
          id="goal-monthly"
          value={monthlyTarget}
          onChange={setMonthlyTarget}
        />
      </Field>

      <Field label="اولویت" htmlFor="goal-priority" error={errors.priority}>
        <select
          id="goal-priority"
          value={priority}
          onChange={(event) => setPriority(Number(event.target.value))}
        >
          <option value={1}>بالا</option>
          <option value={2}>متوسط</option>
          <option value={3}>پایین</option>
        </select>
      </Field>

      <Field
        label="توضیحات (اختیاری)"
        htmlFor="goal-description"
        error={errors.description}
      >
        <textarea
          id="goal-description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          rows={2}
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
