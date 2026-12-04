import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck, SlidersHorizontal } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { formatJalali } from "@/lib/format";
import { isSubscriptionUsable } from "@/lib/plans";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { AdminUserActions } from "@/components/admin/AdminUserActions";
import { AdminFilters } from "@/components/admin/AdminFilters";

export const metadata: Metadata = {
  title: "پنل مدیریت",
};

const ROLE_LABEL = {
  USER: "کاربر",
  ADMIN: "مدیر",
  SUPER_ADMIN: "مدیر ارشد",
} as const;

const PLAN_LABEL = {
  FREE: "رایگان",
  PRO: "حرفه‌ای",
} as const;

const SUB_STATUS_LABEL = {
  ACTIVE: { label: "فعال", tone: "g" },
  GRACE: { label: "مهلت پرداخت", tone: "g" },
  EXPIRED: { label: "منقضی", tone: "r" },
  CANCELED: { label: "لغو‌شده", tone: "r" },
} as const;

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user } = await requireAdmin();
  const params = await searchParams;
  const rawQuery = Array.isArray(params.q) ? params.q[0] : params.q;
  const query = (rawQuery ?? "").trim().slice(0, 80);
  const rawStatus = Array.isArray(params.status) ? params.status[0] : params.status;
  const status =
    rawStatus === "ACTIVE" || rawStatus === "SUSPENDED" ? rawStatus : undefined;
  const rawRole = Array.isArray(params.role) ? params.role[0] : params.role;
  const roleFilter: "USER" | "ADMIN" | "SUPER_ADMIN" | undefined =
    rawRole === "USER" || rawRole === "ADMIN" || rawRole === "SUPER_ADMIN"
      ? rawRole
      : undefined;

  const where = {
    ...(status ? { status: status as "ACTIVE" | "SUSPENDED" } : {}),
    ...(roleFilter ? { role: roleFilter } : {}),
    ...(query
      ? {
          OR: [
            { email: { contains: query, mode: "insensitive" as const } },
            { name: { contains: query, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const now = new Date();
  const [users, total, active, suspended, proRows, proSubscriptions] =
    await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 50,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          status: true,
          createdAt: true,
          subscriptions: {
            where: { plan: "PRO", status: { in: ["ACTIVE", "GRACE"] } },
            orderBy: { startsAt: "desc" },
            take: 1,
            select: { endsAt: true, status: true },
          },
        },
      }),
      prisma.user.count(),
      prisma.user.count({ where: { status: "ACTIVE" } }),
      prisma.user.count({ where: { status: "SUSPENDED" } }),
      prisma.subscription.findMany({
        where: {
          plan: "PRO",
          status: { in: ["ACTIVE", "GRACE"] },
          OR: [{ endsAt: null }, { endsAt: { gt: now } }],
        },
        distinct: ["userId"],
        select: { userId: true },
      }),
      prisma.subscription.findMany({
        orderBy: { createdAt: "desc" },
        take: 8,
        select: {
          id: true,
          plan: true,
          status: true,
          startsAt: true,
          endsAt: true,
          user: { select: { email: true } },
        },
      }),
    ]);

  const isSuper = user.role === "SUPER_ADMIN";

  return (
    <div>
      <PageHeader
        title="پنل مدیریت پلتفرم"
        subtitle="دسترسی به داده مالی کاربران به‌صورت پیش‌فرض بسته است؛ این پنل فقط وضعیت حساب و اشتراک را نشان می‌دهد."
        actions={
          <div className="row" style={{ gap: 8 }}>
            <Link className="btn ghost" href="/dashboard">
              داشبورد من
            </Link>
            <Link className="btn ghost" href="/admin/settings">
              <SlidersHorizontal size={16} />
              تنظیمات اشتراک
            </Link>
            <Link className="btn ghost" href="/admin/audit">
              <ShieldCheck size={16} />
              گزارش رویدادها
            </Link>
          </div>
        }
      />

      <div className="g4" style={{ marginBottom: 16 }}>
        {[
          { label: "کل کاربران", value: total, color: "#2563EB" },
          { label: "فعال", value: active, color: "#10B981" },
          { label: "حرفه‌ای", value: proRows.length, color: "#6D5EF0" },
          { label: "تعلیق‌شده", value: suspended, color: "#F05270" },
        ].map((stat) => (
          <article className="card flat admin-stat" key={stat.label}>
            <small className="muted">{stat.label}</small>
            <b className="big" style={{ color: stat.color }}>
              {stat.value.toLocaleString("fa-IR")}
            </b>
          </article>
        ))}
      </div>

      <AdminFilters
        initialQuery={query}
        initialStatus={status ?? ""}
        initialRole={roleFilter ?? ""}
      />

      {users.length === 0 ? (
        <div className="card flat">
          <EmptyState
            icon="Users"
            title="کاربری پیدا نشد"
            description="عبارت جستجو یا فیلتر وضعیت را تغییر بده."
          />
        </div>
      ) : (
        <div className="card flat" style={{ overflowX: "auto" }}>
          <table className="tbl admin-table" style={{ minWidth: 640 }}>
            <thead>
              <tr>
                <th>کاربر</th>
                <th>نقش</th>
                <th>وضعیت</th>
                <th>عضویت</th>
                <th>اشتراک</th>
                <th>عملیات</th>
              </tr>
            </thead>
            <tbody>
              {users.map((row) => {
                const subscription = row.subscriptions[0];
                const isPro = Boolean(
                  subscription && isSubscriptionUsable(subscription, now),
                );
                return (
                  <tr key={row.id}>
                    <td>
                      <b>{row.name}</b>
                      <br />
                      <small className="muted">{row.email}</small>
                    </td>
                    <td>
                      <span className="pill n">{ROLE_LABEL[row.role]}</span>
                    </td>
                    <td>
                      <span className={`pill ${row.status === "ACTIVE" ? "g" : "r"}`}>
                        {row.status === "ACTIVE" ? "فعال" : "تعلیق‌شده"}
                      </span>
                    </td>
                    <td>
                      <small>{formatJalali(row.createdAt.toISOString())}</small>
                    </td>
                    <td>
                      {isPro ? (
                        <small>
                          حرفه‌ای
                          <br />
                          {subscription?.endsAt
                            ? `تا ${formatJalali(subscription.endsAt.toISOString())}`
                            : "بی‌پایان"}
                        </small>
                      ) : (
                        <span className="pill">رایگان</span>
                      )}
                    </td>
                    <td>
                      <AdminUserActions
                        userId={row.id}
                        role={row.role}
                        status={row.status}
                        isPro={isPro}
                        isSuper={isSuper}
                        isSelf={row.id === user.id}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <article className="card flat" style={{ marginTop: 16 }}>
        <div className="admin-subs-head">
          <h3>آخرین اشتراک‌ها</h3>
          <small className="muted">
            {proSubscriptions.length} رویداد اخیر
          </small>
        </div>
        {proSubscriptions.length === 0 ? (
          <p className="muted" style={{ fontSize: 13, marginTop: 8 }}>
            هنوز اشتراکی ثبت نشده است.
          </p>
        ) : (
          <ul className="admin-subs">
            {proSubscriptions.map((item) => {
              const statusText = SUB_STATUS_LABEL[item.status];
              const initial = item.user.email.charAt(0).toUpperCase();
              return (
                <li className="admin-sub" key={item.id}>
                  <span className="admin-sub-avatar" aria-hidden="true">
                    {initial}
                  </span>
                  <div className="admin-sub-main">
                    <b>{item.user.email}</b>
                    <div className="admin-sub-tags">
                      <span className="pill n">{PLAN_LABEL[item.plan]}</span>
                      <span className={`pill ${statusText.tone}`}>
                        {statusText.label}
                      </span>
                    </div>
                  </div>
                  <div className="admin-sub-range">
                    <small className="muted">
                      از {formatJalali(item.startsAt.toISOString())}
                    </small>
                    <small className="muted">
                      {item.endsAt
                        ? `تا ${formatJalali(item.endsAt.toISOString())}`
                        : "بدون تاریخ پایان"}
                    </small>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </article>
    </div>
  );
}
