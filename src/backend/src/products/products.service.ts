import type {Prisma} from "@prisma/client";
import { postInventory } from "../common/inventory";
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { CreateProductDto } from "./dto/create-product.dto";
import { UpdateProductDto } from "./dto/update-product.dto";

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}

  async listProducts(userId: string, companyId: string) {
    await this.assertMember(userId, companyId);
    return this.prisma.product.findMany({
      where: { companyId },
      orderBy: { createdAt: "desc" },
    });
  }

  async getProduct(userId: string, companyId: string, productId: string) {
    await this.assertMember(userId, companyId);
    const product = await this.prisma.product.findFirst({
      where: { id: productId, companyId },
    });
    if (!product) {
      throw new NotFoundException("Product not found");
    }
    return product;
  }

  async createProduct(userId: string, companyId: string, dto: CreateProductDto) {
    await this.assertMember(userId, companyId);
    const code = dto.code ?? (await this.generateCode(companyId));
    if (code) {
      const existing = await this.prisma.product.findFirst({
        where: { companyId, code },
      });
      if (existing) {
        throw new ConflictException("Product code already exists");
      }
    }
    return this.prisma.$transaction(tx=>this.createWithinTx(tx,userId,companyId,dto,code));
  }

  async createWithinTx(tx:Prisma.TransactionClient,userId:string,companyId:string,dto:CreateProductDto,code:string){
    const stock = dto.stock ?? 0;
    const value = stock * (dto.buyPrice ?? 0);
    if (stock && (dto.type === "jasa" || !value)) throw new BadRequestException("Stok awal memerlukan barang dan harga beli");
      const date = new Date();
      const company = await tx.company.findUniqueOrThrow({ where: { id: companyId } });
      if (stock && company.closedThrough && date.toISOString().slice(0, 10) <= company.closedThrough.toISOString().slice(0, 10)) {
        throw new BadRequestException("Periode akuntansi ditutup");
      }
      const product = await tx.product.create({ data: {
        companyId, code, name: dto.name.trim(), type: dto.type, unit: dto.unit, buyPrice: dto.buyPrice,
        price: dto.price, stock, inventoryValue: value, inventoryAsOf: stock ? date : null,
        stockEvents: stock ? {create: {date, reason: "Stok awal", quantity: stock, balance: stock, valueChange: value, value, actor: userId}} : undefined,
      } });
      await postInventory(tx, companyId, product.id, date, value, "opening_product", "Stok awal " + product.name);
      return product;
  }

  async updateProduct(userId: string, companyId: string, productId: string, dto: UpdateProductDto) {
    await this.assertMember(userId, companyId);
    const existing = await this.prisma.product.findFirst({
      where: { id: productId, companyId },
    });
    if (!existing) {
      throw new NotFoundException("Product not found");
    }
    if ((dto.stock != null && dto.stock !== existing.stock) || (dto.type && dto.type !== existing.type)) {
      throw new BadRequestException("Stok dan tipe tidak dapat diubah melalui edit produk");
    }
    if (dto.verifiedValue != null) {
      const member = await this.prisma.companyMember.findUnique({ where: { userId_companyId: { userId, companyId } } });
      if (member?.role !== "owner") throw new ForbiddenException("Hanya pemilik dapat memverifikasi persediaan");
      if (existing.inventoryValue != null || !existing.stock || existing.type === "jasa") throw new BadRequestException("Nilai persediaan sudah ditetapkan");
    }
    if (dto.code) {
      const conflict = await this.prisma.product.findFirst({
        where: { companyId, code: dto.code, id: { not: productId } },
      });
      if (conflict) {
        throw new ConflictException("Product code already exists");
      }
    }
    return this.prisma.product.update({
      where: { id: productId, companyId, ...(dto.verifiedValue != null ? { inventoryValue: null, stock: existing.stock } : {}) },
      data: {
        code: dto.code,
        name: dto.name !== undefined ? String(dto.name).trim() : undefined,
        type: dto.type,
        unit: dto.unit,
        buyPrice: dto.buyPrice,
        price: dto.price,
        ...(dto.verifiedValue != null ? { inventoryValue: dto.verifiedValue, inventoryAsOf: new Date() } : {}),
      },
    });
  }

  async deleteProduct(userId: string, companyId: string, productId: string) {
    await this.assertMember(userId, companyId);
    const existing = await this.prisma.product.findFirst({
      where: { id: productId, companyId },
    });
    if (!existing) {
      throw new NotFoundException("Product not found");
    }
    if (existing.stock) throw new BadRequestException("Produk masih memiliki stok");
    if (await this.prisma.stockEvent.count({where: {productId}})) throw new BadRequestException("Produk memiliki riwayat stok");
    await this.prisma.product.delete({ where: { id: productId, companyId, stock: 0, purchases: { none: {} }, sales: { none: {} } } });
    return { success: true };
  }

  private async assertMember(userId: string, companyId: string) {
    const membership = await this.prisma.companyMember.findUnique({
      where: { userId_companyId: { userId, companyId } },
    });
    if (!membership) {
      throw new ForbiddenException("Not a member of this company");
    }
  }

  private async generateCode(companyId: string) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const random = Math.random().toString(36).slice(2, 6).toUpperCase();
      const time = Date.now().toString(36).toUpperCase().slice(-4);
      const code = `PRD-${time}${random}`;
      const exists = await this.prisma.product.findFirst({
        where: { companyId, code },
        select: { id: true },
      });
      if (!exists) {
        return code;
      }
    }
    throw new ConflictException("Unable to generate product code");
  }
}
