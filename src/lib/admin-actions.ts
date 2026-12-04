"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "./db";
import { requireUser } from "./session";
import {
  adminUserSchema,
  fieldErrorsOf,
  type ActionResult,
} from "./validations";

const DAY = 86_400_000;

function failure(message: string): ActionResult {
  return { ok: false, error: message };
}

async function safeAdminMutation(
  label: string,
  run: () => Promise<unknown>,
): Promise<ActionResult | null> {
  try {
    await run();
    return null;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // Keep the full error in server logs; never leak DB details to the client.
    console.error(`[admin:${label}]`, message);
    return failure("عملیات مدیریتی انجام نشد. جزئیات در لاگ سرور ثبت شد.");
  }
}

async function logAdminAction(
  actor: { id: string; email: string },
  action: string,
  targetType: string,
  targetId: string,
  metadata: Record<string, string | number | null>,
) {
  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      actorEmail: actor.email,
      action,
      targetType,
      targetId,
      metadata,
    },
  });
}

/**
 * Administrative mutations. Authorization is re-read from the database-backed
 * session on every call; the client never sends a role or a plan.
 */
export async function adminUpdateUser(input: unknown): Promise<ActionResult> {
  const { user } = await requireUser();
  if (user.role !== "ADMIN" && user.role !== "SUPER_ADMIN") {
    return failure("دسترسی مدیریتی ندارید");
  }
  const isSuper = user.role === "SUPER_ADMIN";

  const parsed = adminUserSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "درخواست معتبر نیست", fieldErrors: fieldErrorsOf(parsed.error) };
  }
  const { userId, action, role, days, note } = parsed.data;

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, role: true, status: true },
  });
  if (!target) return failure("کاربر پیدا نشد");

  if (!isSuper && target.role !== "USER") {
    return failure("فقط مدیر ارشد می‌تواند روی حساب مدیران عمل کند");
  }
  if (target.id === user.id && action === "SUSPEND") {
    return failure("نمی‌توانید حساب خودتان را تعلیق کنید");
  }

  if (action === "ACTIVATE" || action === "SUSPEND") {
    const status = action === "ACTIVATE" ? "ACTIVE" : "SUSPENDED";
    if (status === "SUSPENDED" && target.role === "SUPER_ADMIN") {
      const supers = await prisma.user.count({
        where: { role: "SUPER_ADMIN", status: "ACTIVE", id: { not: target.id } },
      });
      if (supers === 0) {
        return failure("آخرین مدیر ارشد فعال را نمی‌توان تعلیق کرد");
      }
    }
    const failed = await safeAdminMutation("set_status", () =>
      prisma.$transaction(async (tx) => {
        await tx.user.update({ where: { id: target.id }, data: { status } });
        if (status === "SUSPENDED") {
          await tx.session.deleteMany({ where: { userId: target.id } });
        }
        await tx.auditLog.create({
          data: {
            actorId: user.id,
            actorEmail: user.email,
            action,
            targetType: "user",
            targetId: target.id,
            metadata: { email: target.email, note: note ?? null },
          },
        });
      }),
    );
    if (failed) return failed;
    revalidatePath("/admin");
    return { ok: true };
  }

  if (action === "GRANT_PRO") {
    const duration = days ?? 30;
    const startsAt = new Date();
    const endsAt = new Date(startsAt.getTime() + duration * DAY);

    const failed = await safeAdminMutation("grant_pro", () =>
      prisma.$transaction(async (tx) => {
      await tx.subscription.updateMany({
        where: { userId: target.id, status: { in: ["ACTIVE", "GRACE"] } },
        data: { status: "EXPIRED" },
      });
      const subscription = await tx.subscription.create({
        data: {
          userId: target.id,
          plan: "PRO",
          status: "ACTIVE",
          startsAt,
          endsAt,
          source: "MANUAL",
          note: note ?? null,
          createdBy: user.id,
        },
      });
      await tx.subscriptionEvent.create({
        data: {
          userId: target.id,
          subscriptionId: subscription.id,
          actorId: user.id,
          action: "GRANT_PRO",
          plan: "PRO",
          startsAt,
          endsAt,
          note: note ?? null,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorEmail: user.email,
          action: "subscription.grant",
          targetType: "user",
          targetId: target.id,
          metadata: { email: target.email, days: duration, endsAt: endsAt.toISOString() },
        },
      });
      }),
    );
    if (failed) return failed;

    revalidatePath("/admin");
    revalidatePath("/billing");
    return { ok: true };
  }

  if (action === "REVOKE_PRO") {
    const failed = await safeAdminMutation("revoke_pro", () =>
      prisma.$transaction(async (tx) => {
      await tx.subscription.updateMany({
        where: { userId: target.id, status: { in: ["ACTIVE", "GRACE"] } },
        data: { status: "CANCELED" },
      });
      await tx.subscriptionEvent.create({
        data: {
          userId: target.id,
          actorId: user.id,
          action: "REVOKE_PRO",
          plan: "PRO",
          note: note ?? null,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: user.id,
          actorEmail: user.email,
          action: "subscription.revoke",
          targetType: "user",
          targetId: target.id,
          metadata: { email: target.email },
        },
      });
      }),
    );
    if (failed) return failed;

    revalidatePath("/admin");
    revalidatePath("/billing");
    return { ok: true };
  }

  if (action === "DELETE_USER") {
    if (!isSuper) return failure("حذف کاربر فقط توسط مدیر ارشد امکان‌پذیر است");
    if (target.id === user.id) return failure("نمی‌توانید حساب خودتان را حذف کنید");
    if (target.role === "SUPER_ADMIN") {
      const supers = await prisma.user.count({
        where: { role: "SUPER_ADMIN", status: "ACTIVE", id: { not: target.id } },
      });
      if (supers === 0) {
        return failure("آخرین مدیر ارشد فعال را نمی‌توان حذف کرد");
      }
    }

    const failed = await safeAdminMutation("delete_user", () =>
      prisma.$transaction(async (tx) => {
        // Log first so the destructive event survives the user's removal.
        await tx.auditLog.create({
          data: {
            actorId: user.id,
            actorEmail: user.email,
            action: "user.delete",
            targetType: "user",
            targetId: target.id,
            metadata: { email: target.email, role: target.role },
          },
        });
        // WalletTransfer.fromWallet/toWallet are onDelete: Restrict; clear them
        // before the cascade reaches the user's wallets.
        await tx.walletTransfer.deleteMany({ where: { userId: target.id } });
        await tx.user.delete({ where: { id: target.id } });
      }),
    );
    if (failed) return failed;
    revalidatePath("/admin");
    return { ok: true };
  }

  if (action === "SET_ROLE") {
    if (!isSuper) return failure("تغییر نقش فقط توسط مدیر ارشد امکان‌پذیر است");
    if (!role) return failure("نقش جدید مشخص نیست");

    if (target.role === "SUPER_ADMIN" && role !== "SUPER_ADMIN") {
      const supers = await prisma.user.count({
        where: { role: "SUPER_ADMIN", status: "ACTIVE", id: { not: target.id } },
      });
      if (supers === 0) {
        return failure("آخرین مدیر ارشد را نمی‌توان تغییر نقش داد");
      }
    }

    const failed = await safeAdminMutation("set_role", () =>
      prisma.$transaction(async (tx) => {
        await tx.user.update({ where: { id: target.id }, data: { role } });
        await tx.auditLog.create({
          data: {
            actorId: user.id,
            actorEmail: user.email,
            action: "user.role",
            targetType: "user",
            targetId: target.id,
            metadata: { email: target.email, from: target.role, to: role },
          },
        });
      }),
    );
    if (failed) return failed;
    revalidatePath("/admin");
    return { ok: true };
  }

  return failure("عملیات ناشناخته است");
}
