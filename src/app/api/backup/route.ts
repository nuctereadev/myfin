import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getOptionalUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";

export const dynamic = "force-dynamic";

function toJSON(value: unknown): string {
  return JSON.stringify(value, (_key, item) =>
    typeof item === "bigint" ? item.toString() : item,
  );
}

/**
 * Pro-only full backup of the signed-in user's financial data as JSON. Money is
 * exported as strings so no precision is lost; the scope is always `userId`.
 */
export async function GET() {
  const context = await getOptionalUser();
  if (!context) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { entitlements } = await getEntitlements(context.user.id, context.user.role);
  if (!entitlements.exports) {
    return NextResponse.json(
      { error: "ظ¾ط´طھغŒط¨ط§ظ†â€Œع¯غŒط±غŒ ظ…ط®طµظˆطµ ط§ط´طھط±ط§ع© ط­ط±ظپظ‡â€Œط§غŒ ط§ط³طھ" },
      { status: 403 },
    );
  }

  const userId = context.user.id;

  const [
    transactions,
    payments,
    goals,
    goalContributions,
    budgets,
    budgetTransfers,
    investments,
    categories,
    wallets,
    walletGroups,
    walletOpeningBalances,
    bankAccountProfiles,
    bankCards,
    walletTransfers,
    debts,
    debtPayments,
    reconciliations,
  ] = await Promise.all([
    prisma.transaction.findMany({ where: { userId } }),
    prisma.payment.findMany({ where: { userId } }),
    prisma.goal.findMany({ where: { userId } }),
    prisma.goalContribution.findMany({ where: { userId } }),
    prisma.budget.findMany({ where: { userId } }),
    prisma.budgetTransfer.findMany({ where: { userId } }),
    prisma.investment.findMany({ where: { userId } }),
    prisma.category.findMany({ where: { userId } }),
    prisma.wallet.findMany({ where: { userId } }),
    prisma.walletGroup.findMany({ where: { userId } }),
    prisma.walletOpeningBalance.findMany({ where: { userId } }),
    prisma.bankAccountProfile.findMany({ where: { userId } }),
    prisma.bankCard.findMany({ where: { userId } }),
    prisma.walletTransfer.findMany({ where: { userId } }),
    prisma.debt.findMany({ where: { userId } }),
    prisma.debtPayment.findMany({ where: { userId } }),
    prisma.walletReconciliation.findMany({ where: { userId } }),
  ]);

  const backup = {
    meta: {
      app: "myfin",
      version: 1,
      exportedAt: new Date().toISOString(),
      plan: entitlements.plan,
    },
    summary: {
      transactions: transactions.length,
      payments: payments.length,
      goals: goals.length,
      budgets: budgets.length,
      investments: investments.length,
      categories: categories.length,
      wallets: wallets.length,
      bankCards: bankCards.length,
      debts: debts.length,
    },
    transactions,
    payments,
    goals,
    goalContributions,
    budgets,
    budgetTransfers,
    investments,
    categories,
    wallets,
    walletGroups,
    walletOpeningBalances,
    bankAccountProfiles,
    bankCards,
    walletTransfers,
    debts,
    debtPayments,
    reconciliations,
  };

  const filename = `myfin-backup-${new Date().toISOString().slice(0, 10)}.json`;

  return new NextResponse(toJSON(backup), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

