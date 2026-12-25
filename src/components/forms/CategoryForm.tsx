"use client";

import { useState, useTransition } from "react";
import { useDataAdapter } from "@/lib/adapter/context";
import { GOAL_COLORS } from "@/lib/constants";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { FormAlert } from "./formUtils";

export function CategoryForm({ onDone }: { onDone: () => void }) {
  const { toast } = useToast();
  const adapter = useDataAdapter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const [type, setType] = useState<"EXPENSE" | "INCOME">("EXPENSE");
  const [color, setColor] = useState<string>(GOAL_COLORS[1]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});

    startTransition(async () => {
      const result = await adapter.categories.create({ name, type, color });
      if (result.ok) {
        toast("دسته‌بندی ساخته شد");
        onDone();
        return;
      }
      setError(result.error);
      setErrors(result.fieldErrors ?? {});
    });
  }

  return (
    <form onSubmit={submit} noValidate>
      <Field label="نام دسته" htmlFor="cat-name" error={errors.name}>
        <input
          id="cat-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="مثلاً اشتراک نرم‌افزار"
          autoFocus
        />
      </Field>

      <Field label="نوع" htmlFor="cat-type" error={errors.type}>
        <select
          id="cat-type"
          value={type}
          onChange={(event) => setType(event.target.value as "EXPENSE" | "INCOME")}
        >
          <option value="EXPENSE">هزینه</option>
          <option value="INCOME">درآمد</option>
        </select>
      </Field>

      <Field label="رنگ">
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
        ساخت دسته
      </button>
    </form>
  );
}
