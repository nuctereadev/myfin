"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateProfile } from "@/lib/actions";
import { useToast } from "@/components/providers/ToastProvider";
import { Field } from "@/components/ui/Field";
import { FormAlert } from "@/components/forms/formUtils";

export function ProfileForm({ initialName }: { initialName: string }) {
  const { toast } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});

    startTransition(async () => {
      const result = await updateProfile({ name });
      if (result.ok) {
        toast("پروفایل به‌روزرسانی شد");
        router.refresh();
        return;
      }
      setError(result.error);
      setErrors(result.fieldErrors ?? {});
    });
  }

  return (
    <form onSubmit={submit} noValidate>
      <Field label="نام نمایشی" htmlFor="profile-name" error={errors.name}>
        <input
          id="profile-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoComplete="name"
        />
      </Field>
      <FormAlert message={error} />
      <button type="submit" className="btn sm" disabled={pending} style={{ marginTop: 10 }}>
        {pending ? <span className="spinner" /> : null}
        ذخیره نام
      </button>
    </form>
  );
}
