import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { formatJalali, fa } from "@/lib/format";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";

export const metadata: Metadata = {
  title: "گزارش رویدادهای مدیریتی",
};

export default async function AdminAuditPage() {
  await requireAdmin();

  const logs = await prisma.auditLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return (
    <div>
      <PageHeader
        title="گزارش رویدادها"
        subtitle="لاگ فقط-افزودنی؛ تغییر یا حذف رکوردها در سطح دیتابیس مسدود است."
        actions={
          <Link className="btn ghost" href="/admin">
            بازگشت به پنل
          </Link>
        }
      />

      {logs.length === 0 ? (
        <div className="card flat">
          <EmptyState
            icon="ShieldCheck"
            title="رویدادی ثبت نشده است"
            description="هر اقدام مدیریتی روی حساب‌ها و اشتراک‌ها اینجا ثبت می‌شود."
          />
        </div>
      ) : (
        <div className="card flat" style={{ overflowX: "auto" }}>
          <table className="tbl" style={{ minWidth: 720 }}>
            <thead>
              <tr>
                <th>زمان</th>
                <th>مدیر</th>
                <th>عملیات</th>
                <th>هدف</th>
                <th>جزئیات</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log.id}>
                  <td>
                    <small>{formatJalali(log.createdAt.toISOString())}</small>
                  </td>
                  <td>
                    <small>{log.actorEmail}</small>
                  </td>
                  <td>
                    <span className="pill n">{log.action}</span>
                  </td>
                  <td>
                    <small>
                      {log.targetType} — {log.targetId?.slice(0, 8) ?? "—"}
                    </small>
                  </td>
                  <td>
                    <small className="muted" dir="ltr" style={{ textAlign: "left" }}>
                      {log.metadata ? JSON.stringify(log.metadata) : "—"}
                    </small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <small className="muted">{fa(logs.length)} رویداد اخیر</small>
        </div>
      )}
    </div>
  );
}
