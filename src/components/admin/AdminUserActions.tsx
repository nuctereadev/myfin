"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { adminUpdateUser } from "@/lib/admin-actions";
import { useToast } from "@/components/providers/ToastProvider";

export function AdminUserActions({
  userId,
  role,
  status,
  isPro,
  isSuper,
  isSelf,
}: {
  userId: string;
  role: "USER" | "ADMIN" | "SUPER_ADMIN";
  status: "ACTIVE" | "SUSPENDED";
  isPro: boolean;
  isSuper: boolean;
  isSelf: boolean;
}) {
  const { toast } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [days, setDays] = useState(30);

  function run(input: Parameters<typeof adminUpdateUser>[0], message: string) {
    startTransition(async () => {
      try {
        const result = await adminUpdateUser(input);
        toast(result.ok ? message : result.error, result.ok ? "success" : "error");
        if (result.ok) router.refresh();
      } catch (error) {
        console.error(error);
        const stale = error instanceof Error && /Server Action/i.test(error.message);
        toast(
          stale
            ? "این صفحه از نسخه قدیمی برنامه باز شده است؛ یک‌بار صفحه را رفرش کنید."
            : "عملیات انجام نشد؛ دوباره تلاش کنید.",
          "error",
        );
        router.refresh();
      }
    });
  }

  function toggleStatus() {
    if (status === "ACTIVE") {
      const confirmed = window.confirm(
        `حساب کاربر تعلیق شود؟ نشست‌های فعال او بسته می‌شود.${
          isSelf ? " (حساب خودتان قابل تعلیق نیست)" : ""
        }`,
      );
      if (!confirmed) return;
    }
    run(
      { userId, action: status === "ACTIVE" ? "SUSPEND" : "ACTIVATE" },
      status === "ACTIVE" ? "حساب تعلیق شد" : "حساب فعال شد",
    );
  }

  return (
    <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
      <button
        type="button"
        className="btn sm ghost"
        disabled={pending || (isSelf && status === "ACTIVE")}
        onClick={toggleStatus}
      >
        {status === "ACTIVE" ? "تعلیق" : "فعال‌سازی"}
      </button>

      {isPro ? (
        <button
          type="button"
          className="btn sm ghost"
          disabled={pending}
          onClick={() =>
            run({ userId, action: "REVOKE_PRO" }, "دسترسی حرفه‌ای لغو شد")
          }
        >
          لغو Pro
        </button>
      ) : (
        <span className="row" style={{ gap: 4 }}>
          <select
            aria-label="مدت اشتراک"
            value={days}
            onChange={(event) => setDays(Number(event.target.value))}
            style={{ width: 90 }}
          >
            <option value={30}>۳۰ روز</option>
            <option value={90}>۹۰ روز</option>
            <option value={180}>۱۸۰ روز</option>
            <option value={365}>۳۶۵ روز</option>
          </select>
          <button
            type="button"
            className="btn sm"
            disabled={pending}
            onClick={() =>
              run({ userId, action: "GRANT_PRO", days }, "اشتراک حرفه‌ای فعال شد")
            }
          >
            اعطای Pro
          </button>
        </span>
      )}

      {isSuper ? (
        <select
          aria-label="نقش کاربر"
          value={role}
          disabled={pending}
          onChange={(event) =>
            run(
              {
                userId,
                action: "SET_ROLE",
                role: event.target.value as "USER" | "ADMIN" | "SUPER_ADMIN",
              },
              "نقش کاربر تغییر کرد",
            )
          }
          style={{ width: 120 }}
        >
          <option value="USER">کاربر</option>
          <option value="ADMIN">مدیر</option>
          <option value="SUPER_ADMIN">مدیر ارشد</option>
        </select>
      ) : null}
    </div>
  );
}
