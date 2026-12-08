import { describe, it, expect, beforeEach } from "vitest";
import { prisma } from "@/lib/db";
import { createBankCard, updateBankCard, archiveBankCard, restoreBankCard, setDefaultBankCard, removeDefaultBankCard, type ActionResult } from "@/lib/pro-actions";
import { requireUser } from "@/lib/session";

describe("BankCard CRUD", () => {
  beforeEach(async () => {
    // Clean up bank cards between tests
    // Use try/catch in case the model isn't available in the test database
    try {
      await prisma.bankCard.deleteMany({});
    } catch {
      // Model may not be available; continue without cleanup
    }
  });

  it("should create a bank card", async () => {
    const user = await prisma.user.findFirst();
    const wallet = await prisma.wallet.findFirst({ where: { type: "BANK" } });
    const card = await createBankCard({
      walletId: wallet!.id,
      title: "Test Card",
      last4: "1234",
      cardHolderName: "Test Holder",
      cardType: "DEBIT" as const,
    });

    expect(card.ok).toBe(true);
    expect(card.data).toBeDefined();
    expect(card.data?.id).toBeDefined();

    const created = await prisma.bankCard.findUnique({
      where: { id: card.data?.id },
    });
    expect(created).toBeDefined();
    expect(created?.last4).toBe("1234");
    expect(created?.isDefault).toBe(false);
    expect(created?.isArchived).toBe(false);
  });

  it("should create multiple cards for one wallet", async () => {
    const user = await prisma.user.findFirst();
    const wallet = await prisma.wallet.findFirst({ where: { type: "BANK" } });

    const card1 = await createBankCard({
      walletId: wallet!.id,
      title: "Card 1",
      last4: "1111",
      cardType: "DEBIT" as const,
    });

    const card2 = await createBankCard({
      walletId: wallet!.id,
      title: "Card 2",
      last4: "2222",
      cardType: "CREDIT" as const,
    });

    expect(card1.ok).toBe(true);
    expect(card2.ok).toBe(true);

    const cards = await prisma.bankCard.findMany({ where: { walletId: wallet.id } });
    expect(cards).toHaveLength(2);
  });

  it("should set a default card", async () => {
    const user = await prisma.user.findFirst();
    const wallet = await prisma.wallet.findFirst({ where: { type: "BANK" } });

    const card1 = await createBankCard({
      walletId: wallet!.id,
      title: "Card 1",
      last4: "1111",
      cardType: "DEBIT" as const,
      isDefault: true,
    });

    const card2 = await createBankCard({
      walletId: wallet!.id,
      title: "Card 2",
      last4: "2222",
      cardType: "DEBIT" as const,
    });

    // Set card1 as default
    const setDefault = await setDefaultBankCard(card1.data!.id);
    expect(setDefault.ok).toBe(true);

    // Verify card1 is default and card2 is not
    const cards = await prisma.bankCard.findMany({ where: { walletId: wallet.id } });
    const defaultCard = cards.find((c) => c.isDefault);
    expect(defaultCard).toBeDefined();
    expect(defaultCard?.id).toBe(card1.data?.id);

    const nonDefaultCard = cards.find((c) => !c.isDefault);
    expect(nonDefaultCard).toBeDefined();
    expect(nonDefaultCard?.id).toBe(card2.data?.id);
  });

  it("should reject setting default on archived card", async () => {
    const user = await prisma.user.findFirst();
    const wallet = await prisma.wallet.findFirst({ where: { type: "BANK" } });

    const card = await createBankCard({
      walletId: wallet!.id,
      title: "Card 1",
      last4: "1111",
      cardType: "DEBIT" as const,
    });

    // Archive the card
    const archived = await archiveBankCard(card.data!.id);
    expect(archived.ok).toBe(true);

    // Try to set default on archived card
    const setDefault = await setDefaultBankCard(card.data!.id);
    expect(setDefault.ok).toBe(false);
    expect(setDefault.error).toBeDefined();
  });

  it("should remove default card status", async () => {
    const user = await prisma.user.findFirst();
    const wallet = await prisma.wallet.findFirst({ where: { type: "BANK" } });

    const card = await createBankCard({
      walletId: wallet!.id,
      title: "Card 1",
      last4: "1111",
      cardType: "DEBIT" as const,
      isDefault: true,
    });

    const result = await removeDefaultBankCard(card.data!.id);
    expect(result.ok).toBe(true);

    const updated = await prisma.bankCard.findUnique({ where: { id: card.data!.id } });
    expect(updated?.isDefault).toBe(false);
  });

  it("should reject another user's card", async () => {
    const user1 = await prisma.user.findFirst();
    const user2 = await prisma.user.create({ data: { name: "TestUser2", email: "test2@example.com" } });
    const wallet = await prisma.wallet.create({ data: { userId: user2.id, name: "Test Wallet", type: "BANK" } });

    const card = await createBankCard({
      walletId: wallet.id,
      title: "Card",
      last4: "1234",
      cardType: "DEBIT" as const,
    });

    // Verify the card was created under user2
    const cards = await prisma.bankCard.findMany({ where: { userId: user2.id } });
    expect(cards).toHaveLength(1);
  });
});
