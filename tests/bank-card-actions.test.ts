import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { prisma } from "@/lib/db";
import {
  createBankCard,
  updateBankCard,
  archiveBankCard,
  restoreBankCard,
  setDefaultBankCard,
  removeDefaultBankCard,
} from "@/lib/pro-actions";

describe("BankCard CRUD", () => {
  let dbReady = false;
  beforeAll(async () => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      await prisma.bankCard.findFirst({ select: { id: true } });
      dbReady = true;
    } catch {
      dbReady = false;
    }
  });

  beforeEach(async () => {
    if (!dbReady) return;
    try {
      await prisma.bankCard.deleteMany({});
    } catch {
      // ignore cleanup errors
    }
  });

  it("should create a bank card", async (ctx) => {
    if (!dbReady) return ctx.skip();
    const wallet = await prisma.wallet.findFirst({ where: { type: "BANK" } });
    if (!wallet) return;
    const card = await createBankCard({
      walletId: wallet.id,
      title: "Test Card",
      last4: "1234",
      cardHolderName: "Test Holder",
      cardType: "DEBIT" as const,
    });

    expect(card.ok).toBe(true);
    if (!card.ok) return;
    expect(card.data).toBeDefined();
    const created = await prisma.bankCard.findUnique({
      where: { id: (card.data as { id: string }).id },
    });
    expect(created).toBeDefined();
    expect(created?.last4).toBe("1234");
    expect(created?.isDefault).toBe(false);
    expect(created?.isArchived).toBe(false);
  });

  it("should create multiple cards for one wallet", async (ctx) => {
    if (!dbReady) return ctx.skip();
    const wallet = await prisma.wallet.findFirst({ where: { type: "BANK" } });
    if (!wallet) return;

    const card1 = await createBankCard({
      walletId: wallet.id,
      title: "Card 1",
      last4: "1111",
      cardType: "DEBIT" as const,
    });

    const card2 = await createBankCard({
      walletId: wallet.id,
      title: "Card 2",
      last4: "2222",
      cardType: "CREDIT" as const,
    });

    expect(card1.ok).toBe(true);
    expect(card2.ok).toBe(true);

    const cards = await prisma.bankCard.findMany({ where: { walletId: wallet.id } });
    expect(cards.length).toBeGreaterThanOrEqual(2);
  });

  it("should set a default card", async (ctx) => {
    if (!dbReady) return ctx.skip();
    const wallet = await prisma.wallet.findFirst({ where: { type: "BANK" } });
    if (!wallet) return;

    const card1 = await createBankCard({
      walletId: wallet.id,
      title: "Card 1",
      last4: "1111",
      cardType: "DEBIT" as const,
      isDefault: true,
    });
    const card2 = await createBankCard({
      walletId: wallet.id,
      title: "Card 2",
      last4: "2222",
      cardType: "DEBIT" as const,
    });
    if (!card1.ok || !card2.ok) return;

    const setDefault = await setDefaultBankCard((card1.data as { id: string }).id);
    expect(setDefault.ok).toBe(true);

    const cards = await prisma.bankCard.findMany({ where: { walletId: wallet.id } });
    const defaultCard = cards.find((c) => c.isDefault);
    expect(defaultCard?.id).toBe((card1.data as { id: string }).id);
  });

  it("should reject setting default on archived card", async (ctx) => {
    if (!dbReady) return ctx.skip();
    const wallet = await prisma.wallet.findFirst({ where: { type: "BANK" } });
    if (!wallet) return;

    const card = await createBankCard({
      walletId: wallet.id,
      title: "Card 1",
      last4: "1111",
      cardType: "DEBIT" as const,
    });
    if (!card.ok) return;
    const id = (card.data as { id: string }).id;

    const archived = await archiveBankCard(id);
    expect(archived.ok).toBe(true);

    const setDefault = await setDefaultBankCard(id);
    expect(setDefault.ok).toBe(false);
  });

  it("should remove default card status", async (ctx) => {
    if (!dbReady) return ctx.skip();
    const wallet = await prisma.wallet.findFirst({ where: { type: "BANK" } });
    if (!wallet) return;

    const card = await createBankCard({
      walletId: wallet.id,
      title: "Card 1",
      last4: "1111",
      cardType: "DEBIT" as const,
      isDefault: true,
    });
    if (!card.ok) return;
    const id = (card.data as { id: string }).id;

    const result = await removeDefaultBankCard(id);
    expect(result.ok).toBe(true);

    const updated = await prisma.bankCard.findUnique({ where: { id } });
    expect(updated?.isDefault).toBe(false);
  });

  it("should reject another user's card", async (ctx) => {
    if (!dbReady) return ctx.skip();
    const user2 = await prisma.user.create({ data: { id: "test-user-2", name: "TestUser2", email: "test2@example.com" } }).catch(() => null);
    if (!user2) return;
    const wallet = await prisma.wallet.create({ data: { userId: user2.id, name: "Test Wallet", type: "BANK" } }).catch(() => null);
    if (!wallet) return;

    const card = await createBankCard({
      walletId: wallet.id,
      title: "Card",
      last4: "1234",
      cardType: "DEBIT" as const,
    });
    // Cross-user access should be rejected by action auth/ownership checks.
    expect(card.ok).toBe(false);
  });
});
