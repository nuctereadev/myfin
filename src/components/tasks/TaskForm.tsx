"use client";

import { useState, useTransition } from "react";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { JalaliDateInput } from "@/components/ui/JalaliDateInput";
import { createTask, updateTask } from "@/lib/task-actions";
import {
  TASK_COLORS,
  TASK_KIND_LABELS,
  TASK_PRIORITIES,
  TASK_PRIORITY_META,
  TASK_RECURRENCES,
  TASK_RECURRENCE_LABELS,
  type TaskKind,
  type TaskPriority,
  type TaskRecurrence,
} from "@/lib/task-defs";
import type { TaskDto } from "@/lib/tasks";

const REMINDER_OPTIONS = [
  { value: 0, label: "فقط روز موعد" },
  { value: 1, label: "۱ روز قبل" },
  { value: 2, label: "۲ روز قبل" },
  { value: 3, label: "۳ روز قبل" },
  { value: 7, label: "۱ هفته قبل" },
];

export function TaskForm({
  initial,
  onDone,
  onCancel,
}: {
  initial?: TaskDto | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [kind, setKind] = useState<TaskKind>(initial?.kind ?? "TASK");
  const [priority, setPriority] = useState<TaskPriority>(initial?.priority ?? "MEDIUM");
  const [recurrence, setRecurrence] = useState<TaskRecurrence>(
    initial?.recurrence ?? "NONE",
  );
  const [dueDate, setDueDate] = useState(
    initial?.dueDate ? initial.dueDate.slice(0, 10) : "",
  );
  const [dueTime, setDueTime] = useState(initial?.dueTime ?? "");
  const [reminderDays, setReminderDays] = useState(initial?.reminderDays ?? 0);
  const [targetCount, setTargetCount] = useState(initial?.targetCount ?? 8);
  const [tags, setTags] = useState((initial?.tags ?? []).join("، "));
  const [color, setColor] = useState(initial?.color ?? TASK_COLORS[0]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});

    if (!title.trim()) {
      setErrors({ title: "عنوان تسک را وارد کنید" });
      return;
    }

    const payload = {
      ...(initial ? { id: initial.id } : {}),
      title,
      description: description.trim() || undefined,
      kind,
      priority,
      recurrence: kind === "GOAL" ? "NONE" : recurrence,
      dueDate: dueDate || undefined,
      dueTime: dueTime || undefined,
      reminderDays,
      targetCount: kind === "GOAL" ? targetCount : undefined,
      color,
      tags: tags
        .split(/[،,]/)
        .map((tag) => tag.trim())
        .filter(Boolean)
        .slice(0, 6),
    };

    startTransition(async () => {
      const result = initial ? await updateTask(payload) : await createTask(payload);
      if (result.ok) {
        toast(initial ? "تسک ویرایش شد" : "تسک اضافه شد");
        onDone();
        return;
      }
      setError(result.error);
      setErrors(result.fieldErrors ?? {});
    });
  }

  return (
    <form className="tn-form" onSubmit={submit} noValidate>
      <div className="tn-kinds" role="group" aria-label="نوع تسک">
        {(["TASK", "GOAL"] as TaskKind[]).map((option) => (
          <button
            key={option}
            type="button"
            className={kind === option ? "on" : undefined}
            onClick={() => setKind(option)}
          >
            {TASK_KIND_LABELS[option]}
          </button>
        ))}
        <span className="tn-kinds-hint">
          {kind === "GOAL"
            ? "هدف ماهانه می‌تواند چند بار در ماه ثبت پیشرفت شود."
            : "یک کار مشخص که می‌تواند روزانه یا هفتگی تکرار شود."}
        </span>
      </div>

      <Field label="عنوان" htmlFor="t-title" error={errors.title}>
        <input
          id="t-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="مثلاً پرداخت قبض برق یا ۸ جلسه ورزش"
          autoComplete="off"
          autoFocus
        />
      </Field>

      <div className="tn-form-grid">
        <Field
          label={kind === "GOAL" ? "مهلت هدف (اختیاری)" : "تاریخ انجام (اختیاری)"}
          htmlFor="t-date"
          error={errors.dueDate}
        >
          <JalaliDateInput
            id="t-date"
            value={dueDate}
            onChange={setDueDate}
            allowClear
            placeholder="بدون تاریخ"
          />
        </Field>

        <Field label="ساعت یادآوری (اختیاری)" htmlFor="t-time" error={errors.dueTime}>
          <input
            id="t-time"
            type="time"
            dir="ltr"
            value={dueTime}
            onChange={(event) => setDueTime(event.target.value)}
          />
        </Field>

        <Field label="اولویت" htmlFor="t-priority" error={errors.priority}>
          <select
            id="t-priority"
            value={priority}
            onChange={(event) => setPriority(event.target.value as TaskPriority)}
          >
            {TASK_PRIORITIES.map((option) => (
              <option key={option} value={option}>
                {TASK_PRIORITY_META[option].label}
              </option>
            ))}
          </select>
        </Field>

        {kind === "TASK" ? (
          <Field label="تکرار" htmlFor="t-repeat" error={errors.recurrence}>
            <select
              id="t-repeat"
              value={recurrence}
              onChange={(event) =>
                setRecurrence(event.target.value as TaskRecurrence)
              }
            >
              {TASK_RECURRENCES.map((option) => (
                <option key={option} value={option}>
                  {TASK_RECURRENCE_LABELS[option]}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <Field
            label="تعداد دفعات در ماه"
            htmlFor="t-target"
            error={errors.targetCount}
            hint="چند بار باید این هدف را در ماه انجام دهید؟"
          >
            <input
              id="t-target"
              type="number"
              min={1}
              max={366}
              dir="ltr"
              value={targetCount}
              onChange={(event) => setTargetCount(Number(event.target.value))}
            />
          </Field>
        )}

        <Field label="یادآوری" htmlFor="t-reminder" error={errors.reminderDays}>
          <select
            id="t-reminder"
            value={reminderDays}
            onChange={(event) => setReminderDays(Number(event.target.value))}
          >
            {REMINDER_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>

        <Field
          label="برچسب‌ها (با ویرگول)"
          htmlFor="t-tags"
          error={errors.tags}
          hint="مثلاً خانه، کار، سلامت"
        >
          <input
            id="t-tags"
            value={tags}
            onChange={(event) => setTags(event.target.value)}
            placeholder="خانه، کار"
            autoComplete="off"
          />
        </Field>
      </div>

      <Field label="توضیحات (اختیاری)" htmlFor="t-desc" error={errors.description}>
        <textarea
          id="t-desc"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          rows={2}
          placeholder="جزئیات یا قدم‌های انجام کار"
        />
      </Field>

      <Field label="رنگ">
        <div className="tn-colors">
          {TASK_COLORS.map((item) => (
            <button
              key={item}
              type="button"
              aria-label={`رنگ ${item}`}
              aria-pressed={color === item}
              onClick={() => setColor(item)}
              style={{
                background: item,
                boxShadow:
                  color === item ? `0 0 0 3px var(--s), 0 0 0 5px ${item}` : "none",
              }}
            />
          ))}
        </div>
      </Field>

      {error ? <p className="tn-error">{error}</p> : null}

      <div className="tn-form-actions">
        <button type="submit" className="btn" disabled={pending}>
          {pending ? <span className="spinner" /> : null}
          {initial ? "ذخیره تغییرات" : "افزودن تسک"}
        </button>
        <button type="button" className="btn ghost" onClick={onCancel}>
          انصراف
        </button>
      </div>
    </form>
  );
}
