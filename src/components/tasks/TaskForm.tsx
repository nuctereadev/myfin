"use client";

import { useState, useTransition } from "react";
import { CalendarClock, Plus, SlidersHorizontal, X } from "lucide-react";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { JalaliDateInput } from "@/components/ui/JalaliDateInput";
import { useDataAdapter } from "@/lib/adapter/context";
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
import { todayInput } from "@/lib/format";
import type { TaskDto } from "@/lib/types";

const REMINDER_OPTIONS = [
  { value: 0, label: "روز موعد" },
  { value: 1, label: "۱ روز قبل" },
  { value: 2, label: "۲ روز قبل" },
  { value: 3, label: "۳ روز قبل" },
  { value: 7, label: "۱ هفته قبل" },
];

export function TaskForm({
  initial,
  defaultKind = "TASK",
  onDone,
  onCancel,
}: {
  initial?: TaskDto | null;
  defaultKind?: TaskKind;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { toast } = useToast();
  const adapter = useDataAdapter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [kind, setKind] = useState<TaskKind>(initial?.kind ?? defaultKind);
  const [priority, setPriority] = useState<TaskPriority>(
    initial?.priority ?? "MEDIUM",
  );
  const [recurrence, setRecurrence] = useState<TaskRecurrence>(
    initial?.recurrence ?? "NONE",
  );
  const [dueDate, setDueDate] = useState(
    initial
      ? initial.dueDate
        ? initial.dueDate.slice(0, 10)
        : ""
      : todayInput(),
  );
  const [dueTime, setDueTime] = useState(initial?.dueTime ?? "");
  const [reminderDays, setReminderDays] = useState(initial?.reminderDays ?? 0);
  const [targetCount, setTargetCount] = useState(initial?.targetCount ?? 8);
  const [tags, setTags] = useState<string[]>(initial?.tags ?? []);
  const [tagInput, setTagInput] = useState("");
  const [color, setColor] = useState(initial?.color ?? TASK_COLORS[0]);

  const today = todayInput();
  const tomorrow = todayInput(new Date(Date.now() + 86_400_000));
  const nextWeek = todayInput(new Date(Date.now() + 7 * 86_400_000));

  function addTag(raw: string) {
    const value = raw.trim().replace(/^#/, "");
    if (!value) return;
    if (value.length > 24) {
      toast("هر برچسب حداکثر ۲۴ نویسه باشد", "error");
      return;
    }
    if (tags.length >= 6) {
      toast("حداکثر ۶ برچسب مجاز است", "error");
      return;
    }
    if (!tags.includes(value)) setTags([...tags, value]);
    setTagInput("");
  }

  function onTagKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter" || event.key === "," || event.key === "،") {
      event.preventDefault();
      addTag(tagInput);
      return;
    }
    if (event.key === "Backspace" && !tagInput && tags.length > 0) {
      setTags(tags.slice(0, -1));
    }
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});

    if (!title.trim()) {
      setErrors({ title: "عنوان تسک را وارد کنید" });
      return;
    }

    const extraTag = tagInput.trim().replace(/^#/, "");
    const finalTags = [
      ...new Set([...tags, ...(extraTag ? [extraTag] : [])]),
    ].slice(0, 6);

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
      tags: finalTags,
    };

    startTransition(async () => {
      const result = initial ? await adapter.tasks.update(payload) : await adapter.tasks.create(payload);
      if (result.ok) {
        toast(initial ? "تسک ویرایش شد" : "تسک اضافه شد");
        adapter.refresh();
        onDone();
        return;
      }
      setError(result.error);
      setErrors(result.fieldErrors ?? {});
    });
  }

  return (
    <form className="tk-form" onSubmit={submit} noValidate>
      <div className="tk-kind-seg" role="group" aria-label="نوع تسک">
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
      </div>
      <p className="tk-form-hint">
        {kind === "GOAL"
          ? "هدف ماهانه می‌تواند چند بار در ماه ثبت پیشرفت شود."
          : "یک کار مشخص که می‌تواند روزانه، هفتگی یا ماهانه تکرار شود."}
      </p>

      <div className="tk-form-section">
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

        <Field label="توضیحات (اختیاری)" htmlFor="t-desc" error={errors.description}>
          <textarea
            id="t-desc"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={2}
            placeholder="جزئیات یا قدم‌های انجام کار"
          />
        </Field>
      </div>

      <div className="tk-form-section">
        <div className="tk-form-section-head">
          <CalendarClock />
          <b>زمان‌بندی</b>
        </div>

        <div className="tk-date-presets">
          <button
            type="button"
            className={dueDate === today ? "on" : undefined}
            onClick={() => setDueDate(today)}
          >
            امروز
          </button>
          <button
            type="button"
            className={dueDate === tomorrow ? "on" : undefined}
            onClick={() => setDueDate(tomorrow)}
          >
            فردا
          </button>
          <button
            type="button"
            className={dueDate === nextWeek ? "on" : undefined}
            onClick={() => setDueDate(nextWeek)}
          >
            هفته بعد
          </button>
          {dueDate ? (
            <button type="button" onClick={() => setDueDate("")}>
              بدون تاریخ
            </button>
          ) : null}
        </div>

        <div className="tk-form-grid">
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
          ) : null}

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
        </div>
      </div>

      <div className="tk-form-section">
        <div className="tk-form-section-head">
          <SlidersHorizontal />
          <b>سازمان‌دهی</b>
        </div>

        <div className="fld">
          <span>اولویت</span>
          <div className="tk-priority-seg">
            {TASK_PRIORITIES.map((option) => {
              const meta = TASK_PRIORITY_META[option];
              return (
                <button
                  key={option}
                  type="button"
                  className={priority === option ? "on" : undefined}
                  style={{ "--c": meta.color } as React.CSSProperties}
                  onClick={() => setPriority(option)}
                  aria-pressed={priority === option}
                >
                  <i />
                  {meta.label}
                </button>
              );
            })}
          </div>
        </div>

        {kind === "GOAL" ? (
          <Field
            label="تعداد دفعات در ماه"
            htmlFor="t-target"
            error={errors.targetCount}
            hint="چند بار باید این هدف را در ماه انجام دهید؟"
          >
            <div className="tk-stepper">
              <button
                type="button"
                onClick={() =>
                  setTargetCount(
                    Math.max(1, (Number.isFinite(targetCount) ? targetCount : 1) - 1),
                  )
                }
                aria-label="کاهش تعداد"
              >
                −
              </button>
              <input
                id="t-target"
                type="number"
                min={1}
                max={366}
                dir="ltr"
                value={targetCount}
                onChange={(event) => setTargetCount(Number(event.target.value))}
              />
              <button
                type="button"
                onClick={() =>
                  setTargetCount(
                    Math.min(366, (Number.isFinite(targetCount) ? targetCount : 0) + 1),
                  )
                }
                aria-label="افزایش تعداد"
              >
                +
              </button>
            </div>
          </Field>
        ) : null}

        <div className={`fld${errors.tags ? " bad" : ""}`}>
          <span>برچسب‌ها</span>
          <div className="tk-taginput">
            {tags.map((tag) => (
              <span className="tk-tagchip" key={tag}>
                {tag}
                <button
                  type="button"
                  onClick={() =>
                    setTags((current) => current.filter((item) => item !== tag))
                  }
                  aria-label={`حذف برچسب ${tag}`}
                >
                  <X />
                </button>
              </span>
            ))}
            <input
              id="t-tags"
              value={tagInput}
              onChange={(event) => setTagInput(event.target.value)}
              onKeyDown={onTagKeyDown}
              placeholder={tags.length === 0 ? "مثلاً خانه، کار، سلامت" : "برچسب جدید…"}
              autoComplete="off"
            />
          </div>
          <i className="hint" style={{ fontStyle: "normal" }}>
            با Enter یا ویرگول اضافه کنید؛ حداکثر ۶ برچسب.
          </i>
          <em>{errors.tags ?? ""}</em>
        </div>

        <div className="fld">
          <span>رنگ</span>
          <div className="tk-colors">
            {TASK_COLORS.map((item) => (
              <button
                key={item}
                type="button"
                aria-label={`رنگ ${item}`}
                aria-pressed={color === item}
                className={color === item ? "on" : undefined}
                onClick={() => setColor(item)}
                style={{
                  background: item,
                  boxShadow:
                    color === item
                      ? `0 0 0 3px var(--s), 0 0 0 5px ${item}`
                      : "none",
                }}
              />
            ))}
          </div>
        </div>
      </div>

      {error ? <p className="tk-error">{error}</p> : null}

      <div className="tk-form-actions">
        <button type="submit" className="btn" disabled={pending}>
          {pending ? <span className="spinner" /> : <Plus />}
          {initial
            ? "ذخیره تغییرات"
            : kind === "GOAL"
              ? "افزودن هدف"
              : "افزودن تسک"}
        </button>
        <button type="button" className="btn ghost" onClick={onCancel}>
          انصراف
        </button>
      </div>
    </form>
  );
}
