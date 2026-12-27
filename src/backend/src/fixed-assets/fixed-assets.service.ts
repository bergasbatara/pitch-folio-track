import { createHash, randomUUID } from "node:crypto";
import { monthEnd, monthlyCharge } from "./depreciation";
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { CreateFixedAssetDto } from "./dto/create-fixed-asset.dto";
import { UpdateFixedAssetDto } from "./dto/update-fixed-asset.dto";
import type { Prisma } from "@prisma/client";
import { DEFAULT_ACCOUNTS, DEFAULT_ACCOUNT_CODES } from "../accounts/accounts.defaults";

@Injectable()
export class FixedAssetsService {
  constructor(private readonly prisma: PrismaService) {}

  async listAssets(userId: string, companyId: string, asOf?: string) {
    await this.assertMember(userId, companyId);
    const end = asOf ? new Date(asOf) : new Date();
    if (asOf && (Number.isNaN(end.getTime()) || end.toISOString().slice(0, 10) !== asOf)) {
      throw new BadRequestException("Tanggal laporan aset tidak valid");
    }
    end.setUTCHours(23, 59, 59, 999);

    const [assets, depreciationLines] = await this.prisma.$transaction([
      this.prisma.fixedAsset.findMany({ where: { companyId }, orderBy: { createdAt: "desc" } }),
      this.prisma.journalLine.findMany({
        where: {
          entry: { companyId, source: "depreciation", status: "posted", date: { lte: end } },
          account: { code: DEFAULT_ACCOUNT_CODES.accumulatedDepreciation },
        },
        select: { debit: true, credit: true, entry: { select: { sourceId: true } } },
      }),
    ], { isolationLevel: "RepeatableRead" });

    const depreciationByAsset = new Map<string, number>();
    for (const line of depreciationLines) {
      const assetId = line.entry.sourceId?.split(":")[0];
      if (!assetId) continue;
      depreciationByAsset.set(assetId, (depreciationByAsset.get(assetId) ?? 0) + line.credit - line.debit);
    }
    return assets.map((asset) => ({
      ...asset,
      postedDepreciation: depreciationByAsset.get(asset.id) ?? 0,
    }));
  }

  async getAsset(userId: string, companyId: string, assetId: string) {
    await this.assertMember(userId, companyId);
    const asset = await this.prisma.fixedAsset.findFirst({
      where: { id: assetId, companyId },
    });
    if (!asset) {
      throw new NotFoundException("Fixed asset not found");
    }
    return asset;
  }

  async createAsset(userId: string, companyId: string, dto: CreateFixedAssetDto) {
    await this.assertMember(userId, companyId);
    return this.prisma.$transaction(async (tx) => {
      await this.assertOpen(tx, companyId, dto.acquisitionDate);
      this.validateCost(dto.acquisitionCost, dto.residualValue ?? 0);
      const asset = await tx.fixedAsset.create({
        data: {
          companyId,
          name: String(dto.name ?? "").trim(),
          assetType: String(dto.assetType ?? "tetap").trim(),
          category: String(dto.category ?? "").trim(),
          acquisitionDate: dto.acquisitionDate,
          acquisitionCost: Number(dto.acquisitionCost),
          residualValue: Number(dto.residualValue ?? 0),
          usefulLifeMonths: Number(dto.usefulLifeMonths ?? 0),
          depreciationMethod: String(dto.depreciationMethod ?? "straight_line").trim(),
        },
      });
      await this.upsertAcquisitionJournal(tx, companyId, asset.id, asset.acquisitionCost, asset.acquisitionDate, asset.name);
      return asset;
    });
  }

  async updateAsset(userId: string, companyId: string, assetId: string, dto: UpdateFixedAssetDto) {
    await this.assertMember(userId, companyId);
    const existing = await this.prisma.fixedAsset.findFirst({
      where: { id: assetId, companyId },
    });
    if (!existing) {
      throw new NotFoundException("Fixed asset not found");
    }
    return this.prisma.$transaction(async (tx) => {
      await this.assertMutable(tx, companyId, assetId);
      await this.assertOpen(tx, companyId, dto.acquisitionDate ?? existing.acquisitionDate);
      this.validateCost(dto.acquisitionCost ?? existing.acquisitionCost, dto.residualValue ?? existing.residualValue);
      const updated = await tx.fixedAsset.update({
        where: { id: assetId },
        data: {
          name: dto.name !== undefined ? String(dto.name).trim() : undefined,
          assetType: dto.assetType !== undefined ? String(dto.assetType).trim() : undefined,
          category: dto.category !== undefined ? String(dto.category).trim() : undefined,
          acquisitionDate: dto.acquisitionDate !== undefined ? dto.acquisitionDate : undefined,
          acquisitionCost: dto.acquisitionCost !== undefined ? Number(dto.acquisitionCost) : undefined,
          residualValue: dto.residualValue !== undefined ? Number(dto.residualValue) : undefined,
          usefulLifeMonths: dto.usefulLifeMonths !== undefined ? Number(dto.usefulLifeMonths) : undefined,
          depreciationMethod: dto.depreciationMethod !== undefined ? String(dto.depreciationMethod).trim() : undefined,
        },
      });
      await this.upsertAcquisitionJournal(tx, companyId, updated.id, updated.acquisitionCost, updated.acquisitionDate, updated.name);
      return updated;
    });
  }

  async deleteAsset(userId: string, companyId: string, assetId: string) {
    await this.assertMember(userId, companyId);
    const existing = await this.prisma.fixedAsset.findFirst({
      where: { id: assetId, companyId },
    });
    if (!existing) {
      throw new NotFoundException("Fixed asset not found");
    }
    return this.prisma.$transaction(async (tx) => {
      await this.assertMutable(tx, companyId, assetId);
      await tx.journalEntry.deleteMany({ where: { companyId, sourceId: assetId, source: "fixed_asset" } });
      await tx.fixedAsset.delete({ where: { id: assetId } });
      return { success: true };
    });
  }

  private validateCost(cost: number, residual: number) {
    if (cost <= 0 || residual < 0 || residual > cost) throw new BadRequestException("Nilai perolehan atau residu tidak valid");
  }

  private async assertOpen(tx: Prisma.TransactionClient, companyId: string, date: Date) {
    const company = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { closedThrough: true } });
    if (company.closedThrough && date.toISOString().slice(0, 10) <= company.closedThrough.toISOString().slice(0, 10)) {
      throw new BadRequestException("Periode akuntansi sudah ditutup");
    }
  }

  private async assertMutable(tx: Prisma.TransactionClient, companyId: string, assetId: string) {
    await tx.$queryRaw`SELECT id FROM "FixedAsset" WHERE "companyId"=${companyId} AND id=${assetId} FOR UPDATE`;
    const asset = await tx.fixedAsset.findFirstOrThrow({ where: { companyId, id: assetId } });
    await this.assertOpen(tx, companyId, asset.acquisitionDate);
    if (await tx.journalEntry.findFirst({ where: { companyId, source: "depreciation", sourceId: { startsWith: assetId + ":" } } })) {
      throw new BadRequestException("Aset dengan penyusutan tercatat tidak dapat diubah atau dihapus");
    }
  }

  async postDepreciation(userId: string, companyId: string, assetId: string, date = new Date()) {
    const asset = await this.getAsset(userId, companyId, assetId);
    if (asset.usefulLifeMonths <= 0) throw new BadRequestException("Asset has no depreciation");
    const result = await this.monthly(userId, companyId, date.toISOString().slice(0, 7), true, assetId);
    if (!result.items.length) throw new BadRequestException("Tidak ada penyusutan baru untuk bulan ini");
    return result.items[0];
  }

  async monthly(userId: string, companyId: string, month: string, post: boolean, assetId?: string, expected?: string) {
    const member = await this.assertMember(userId, companyId);
    if (post && member.role !== "owner") throw new ForbiddenException("Owner role required");
    const date = monthEnd(month);
    if (date.toISOString().slice(0, 10) > new Date().toISOString().slice(0, 10)) {
      throw new BadRequestException("Pilih bulan yang sudah berakhir");
    }
    return this.prisma.$transaction(async tx => {
      if (post) {
        await tx.$queryRaw`SELECT id FROM "FixedAsset" WHERE "companyId"=${companyId} ORDER BY id FOR UPDATE`;
      }
      await this.assertOpen(tx, companyId, date);
      const assets = await tx.fixedAsset.findMany({ where: { companyId, id: assetId }, orderBy: [{ name: "asc" }, { id: "asc" }] });
      const entries = await tx.journalEntry.findMany({
        where: { companyId, source: "depreciation", status: "posted" },
        select: { sourceId: true, lines: { where: { account: { code: DEFAULT_ACCOUNT_CODES.accumulatedDepreciation } },
          select: { debit: true, credit: true } } },
      });
      const posted = new Map<string, number>();
      const periods = new Set(entries.map(e => e.sourceId));
      for (const entry of entries) {
        const id = entry.sourceId?.split(":")[0];
        if (id) posted.set(id, (posted.get(id) ?? 0) + entry.lines.reduce((sum, l) => sum + l.credit - l.debit, 0));
      }
      const items = assets.flatMap(asset => {
        const sourceId = asset.id + ":" + month;
        if (periods.has(sourceId)) return [];
        const amount = monthlyCharge(asset, date, posted.get(asset.id) ?? 0);
        return amount > 0 ? [{ sourceId, name: asset.name, amount }] : [];
      });
      const version = createHash("sha256").update(JSON.stringify(items)).digest("hex");
      if (post && expected !== undefined && expected !== version && items.length) {
        throw new BadRequestException("Daftar aset berubah. Periksa kembali pratinjau.");
      }
      if (post && items.length) {
        await this.ensureDefaultAccounts(tx, companyId);
        const expense = await this.getAccountIdByCode(tx, companyId, DEFAULT_ACCOUNT_CODES.depreciationExpense);
        const contra = await this.getAccountIdByCode(tx, companyId, DEFAULT_ACCOUNT_CODES.accumulatedDepreciation);
        const ids = items.map(() => randomUUID());
        await tx.journalEntry.createMany({ data: items.map((item, i) => ({
          id: ids[i], companyId, date, source: "depreciation", sourceId: item.sourceId, status: "posted" as const,
          memo: "Penyusutan " + item.name + " (" + month + ")",
        })) });
        await tx.journalLine.createMany({ data: items.flatMap((item, i) => [
          { entryId: ids[i], accountId: expense, debit: item.amount, credit: 0 },
          { entryId: ids[i], accountId: contra, debit: 0, credit: item.amount },
        ]) });
      }
      return { version, items, total: items.reduce((sum, item) => sum + item.amount, 0) };
    });
  }

  private async assertMember(userId: string, companyId: string) {
    const membership = await this.prisma.companyMember.findUnique({
      where: { userId_companyId: { userId, companyId } },
    });
    if (!membership) {
      throw new ForbiddenException("Not a member of this company");
    }
    return membership;
  }

  private async ensureDefaultAccounts(tx: Prisma.TransactionClient, companyId: string) {
    const existing = await tx.account.findMany({
      where: { companyId },
      select: { code: true },
    });
    const existingCodes = new Set(existing.map((a) => a.code));
    const toCreate = DEFAULT_ACCOUNTS.filter((acc) => !existingCodes.has(acc.code)).map((acc) => ({
      ...acc,
      companyId,
    }));
    if (toCreate.length === 0) return;
    await tx.account.createMany({ data: toCreate, skipDuplicates: true });
  }

  private async getAccountIdByCode(tx: Prisma.TransactionClient, companyId: string, code: string) {
    const account = await tx.account.findFirst({ where: { companyId, code } });
    if (!account) {
      throw new NotFoundException(`Account ${code} not found`);
    }
    return account.id;
  }

  private async upsertAcquisitionJournal(
    tx: Prisma.TransactionClient,
    companyId: string,
    assetId: string,
    amount: number,
    date: Date,
    name: string,
  ) {
    await this.ensureDefaultAccounts(tx, companyId);
    const assetIdAccount = await this.getAccountIdByCode(tx, companyId, DEFAULT_ACCOUNT_CODES.fixedAsset);
    const cashId = await this.getAccountIdByCode(tx, companyId, DEFAULT_ACCOUNT_CODES.cash);

    const existing = await tx.journalEntry.findFirst({
      where: { companyId, source: "fixed_asset", sourceId: assetId },
    });

    if (!existing) {
      const entry = await tx.journalEntry.create({
        data: {
          companyId,
          date,
          memo: `Perolehan aset · ${name}`,
          source: "fixed_asset",
          sourceId: assetId,
          status: "posted",
        },
      });
      await tx.journalLine.createMany({
        data: [
          { entryId: entry.id, accountId: assetIdAccount, debit: amount, credit: 0 },
          { entryId: entry.id, accountId: cashId, debit: 0, credit: amount },
        ],
      });
      return;
    }

    await tx.journalEntry.update({
      where: { id: existing.id },
      data: { date, memo: `Perolehan aset · ${name}`, status: "posted" },
    });
    await tx.journalLine.deleteMany({ where: { entryId: existing.id } });
    await tx.journalLine.createMany({
      data: [
        { entryId: existing.id, accountId: assetIdAccount, debit: amount, credit: 0 },
        { entryId: existing.id, accountId: cashId, debit: 0, credit: amount },
      ],
    });
  }
}
