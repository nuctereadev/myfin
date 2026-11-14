import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getOptionalUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";

export const dynamic = "force-dynamic";

function csvCell(value: string | number | null): string {
  const text = value === null ? "" : String(value);
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/**
 * Pro-only CSV export of the signed-in user's own transactions. No query
 * parameter can widen the scope beyond `userId`.
 */
export async function GET() {
  const context = await getOptionalUser();
  if (!context) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { entitlements } = await getEntitlements(context.user.id, context.user.role);
  if (!entitlements.exports) {
    return NextResponse.json(
      { error: "خروجی گرفتن مخصوص اشتراک حرفه‌ای است" },
      { status: 403 },
    );
  }

  const rows = await prisma.transaction.findMany({
    where: { userId: context.user.id },
    orderBy: { date: "desc" },
    take: 5000,
    select: {
      date: true,
      title: true,
      type: true,
      category: true,
      amount: true,
      note: true,
    },
  });

  const header = ["date", "title", "type", "category", "amount", "note"];
  const lines = [header.join(",")];

  for (const row of rows) {
    lines.push(
      [
        csvCell(row.date.toISOString().slice(0, 10)),
        csvCell(row.title),
        csvCell(row.type),
        csvCell(row.category),
        csvCell(Number(row.amount)),
        csvCell(row.note),
      ].join(","),
    );
  }

  const csv = `\uFEFF${lines.join("\r\n")}`;

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="myfin-transactions-${new Date()
        .toISOString()
        .slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
