import { BadRequestException } from "@nestjs/common";
import type { FixedAsset } from "@prisma/client";

export function monthEnd(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new BadRequestException("Bulan tidak valid");
  const date = new Date(month + "-01T12:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  return date;
}

type Asset = Pick<FixedAsset, "assetType" | "category" | "usefulLifeMonths" | "acquisitionCost" | "residualValue" | "acquisitionDate" | "depreciationMethod">;

export function monthlyCharge(asset: Asset, date: Date, posted: number) {
  const life = asset.usefulLifeMonths;
  const basis = asset.acquisitionCost - asset.residualValue;
  const index = (date.getUTCFullYear() - asset.acquisitionDate.getUTCFullYear()) * 12
    + date.getUTCMonth() - asset.acquisitionDate.getUTCMonth();
  if (asset.assetType !== "tetap" || asset.category === "tanah" || asset.depreciationMethod !== "straight_line" ||
      life <= 0 || index < 0 || index >= life || basis <= posted) return 0;
  // Difference of rounded cumulative values avoids leaving a rounding remainder.
  const accrued = (months: number) => Math.round(basis * (months / life));
  return Math.min(basis - posted, accrued(index + 1) - accrued(index));
}
