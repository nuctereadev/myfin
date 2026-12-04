"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { ListChecks, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { useToast } from "@/components/providers/ToastProvider";
import { setTasksFeature } from "@/lib/task-actions";

export function TasksGate() {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  function enable() {
    startTransition(async () => {
      const result = await setTasksFeature(true);
      if (!result.ok) {
        toast(result.error, "error");
        return;
      }
      toast("تسک‌ها و یادآورها فعال شد", "success");
      router.refresh();
    });
  }

  return (
    <div>
      <PageHeader
        title="تسک‌ها و یادآورها"
        subtitle="این بخش به‌صورت پیش‌فرض غیرفعال است تا میز کارت ساده بماند."
      />

      <div className="card flat tn-gate">
        <span className="tn-gate-art">
          <ListChecks />
        </span>
        <b>کارهای روزانه و اهداف ماه را یک‌جا مدیریت کن</b>
        <p className="muted">
          کارهای روزانه، کارهای تکرارشونده، اهداف ماهانه با پیشرفت شمارشی،
          اولویت‌بندی، برچسب، جست‌وجو و یادآوری در مرورگر — همه با یک کلیک فعال
          می‌شوند و هر زمان خواستی می‌توانی خاموشش کنی.
        </p>
        <ul className="tn-gate-list">
          <li>
            <Sparkles size={14} />
            داده‌هایت فقط برای خودت ذخیره می‌شود و با غیرفعال‌کردن ماژول از بین
            نمی‌رود.
          </li>
          <li>
            <Sparkles size={14} />
            بعد از فعال‌سازی، «تسک‌ها» به منوی اصلی و اعلان‌های سررسید به زنگ
            اضافه می‌شوند.
          </li>
        </ul>
        <button type="button" className="btn" onClick={enable} disabled={pending}>
          {pending ? <span className="spinner" /> : <ListChecks size={16} />}
          فعال‌سازی تسک‌ها
        </button>
      </div>
    </div>
  );
}
