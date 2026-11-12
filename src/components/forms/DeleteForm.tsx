"use client";

import { useState, useTransition } from "react";
import { useToast } from "@/components/providers/ToastProvider";
import { FormAlert } from "./formUtils";

export function DeleteForm({
  message,
  run,
  onDone,
}: {
  message: string;
  run: () => Promise<{ ok: boolean; error?: string }>;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await run();
      if (result.ok) {
        toast("با موفقیت حذف شد");
        onDone();
        return;
      }
      setError(result.error ?? "حذف انجام نشد");
    });
  }

  return (
    <form onSubmit={submit}>
      <p className="muted" style={{ lineHeight: 2 }}>
        {message}
      </p>
      <FormAlert message={error} />
      <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
        <button type="submit" className="btn danger" style={{ flex: 1 }} disabled={pending}>
          {pending ? <span className="spinner" /> : null}
          حذف
        </button>
        <button type="button" className="btn ghost" style={{ flex: 1 }} onClick={onDone}>
          انصراف
        </button>
      </div>
    </form>
  );
}
