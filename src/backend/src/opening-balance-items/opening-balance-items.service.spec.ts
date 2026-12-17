import { BadRequestException, NotFoundException } from "@nestjs/common";
import { OpeningBalanceItemsService } from "./opening-balance-items.service";

describe("OpeningBalanceItemsService", () => {
  const makeService = () => {
    const prisma = {
      companyMember: {
        findUnique: jest.fn(),
      },
      openingBalanceItem: {
        findFirst: jest.fn(),
      },
      $transaction: jest.fn(),
    };
    const service = new OpeningBalanceItemsService(prisma as any);
    return { service, prisma };
  };

  it.each([
    ["asset", "debit", 10_000_000, 0],
    ["asset", "credit", 0, 10_000_000],
    ["equity", "credit", 0, 10_000_000],
  ] as const)("posts %s on its normal %s side against 3999", async (kind, normalBalance, debit, credit) => {
    const { service, prisma } = makeService();
    prisma.companyMember.findUnique.mockResolvedValue({ role: "owner" });
    const createMany = jest.fn();
    prisma.$transaction.mockImplementation(callback => callback({
      company: { findUniqueOrThrow: async () => ({ closedThrough: null }) },
      account: { findFirst: jest.fn()
        .mockResolvedValueOnce({ id: "target", type: kind, normalBalance })
        .mockResolvedValueOnce({ id: "3999", type: "equity", isSystem: true }) },
      openingBalanceItem: { create: async () => ({ id: "item" }), update: jest.fn() },
      journalEntry: { create: async () => ({ id: "entry" }) },
      journalLine: { createMany },
    }));
    await service.create("owner", "company", { kind, accountId: "target", amount: 10_000_000, asOfDate: new Date() });
    expect(createMany).toHaveBeenCalledWith({ data: [
      expect.objectContaining({ accountId: "3999", debit: credit, credit: debit }),
      expect.objectContaining({ accountId: "target", debit, credit }),
    ] });
  });

  it("blocks opening balances through the closed date", async () => {
    const { service, prisma } = makeService();
    prisma.companyMember.findUnique.mockResolvedValue({ role: "owner" });
    prisma.$transaction.mockImplementation(callback => callback({
      company: { findUniqueOrThrow: async () => ({ closedThrough: new Date("2026-12-31") }) },
    }));
    await expect(service.create("owner", "company", {
      kind: "asset", accountId: "target", amount: 100, asOfDate: new Date("2026-12-01"),
    })).rejects.toThrow("Periode akuntansi sudah ditutup");
  });

  it("creates an opening balance item and linked journal entry", async () => {
    const { service, prisma } = makeService();
    prisma.companyMember.findUnique.mockResolvedValue({ role: "owner" });
    prisma.$transaction.mockImplementation(async (callback: any) =>
      callback({
        company: { findUniqueOrThrow: jest.fn().mockResolvedValue({ closedThrough: null }) },
        openingBalanceItem: {
          create: jest.fn().mockResolvedValue({ id: "item-1" }),
          update: jest.fn().mockResolvedValue({ id: "item-1", journalEntryId: "entry-1" }),
        },
        account: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce({ id: "acc-liability", code: "2001", type: "liability" })
            .mockResolvedValueOnce({ id: "perantara", code: "3999", isSystem: true, type: "equity" }),
          create: jest.fn(),
        },
        journalEntry: {
          create: jest.fn().mockResolvedValue({ id: "entry-1" }),
        },
        journalLine: {
          createMany: jest.fn().mockResolvedValue({ count: 2 }),
        },
      }),
    );

    const result = await service.create("user-1", "company-1", {
      kind: "liability",
      accountId: "acc-liability",
      amount: 90000000,
      asOfDate: new Date("2026-04-28T00:00:00.000Z"),
      memo: "Utang Usaha",
    } as any);

    expect(result).toEqual({ id: "item-1", journalEntryId: "entry-1" });
  });

  it("rejects mismatched account type for opening balance kind", async () => {
    const { service, prisma } = makeService();
    prisma.companyMember.findUnique.mockResolvedValue({ role: "owner" });
    prisma.$transaction.mockImplementation(async (callback: any) =>
      callback({
        company: { findUniqueOrThrow: jest.fn().mockResolvedValue({ closedThrough: null }) },
        account: {
          findFirst: jest.fn().mockResolvedValueOnce({ id: "acc-equity", code: "3001", type: "equity" }),
        },
      }),
    );

    await expect(
      service.create("user-1", "company-1", {
        kind: "liability",
        accountId: "acc-equity",
        amount: 1000,
      } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("throws when removing a missing item", async () => {
    const { service, prisma } = makeService();
    prisma.companyMember.findUnique.mockResolvedValue({ role: "owner" });
    prisma.openingBalanceItem.findFirst.mockResolvedValue(null);

    await expect(service.remove("user-1", "company-1", "missing")).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
