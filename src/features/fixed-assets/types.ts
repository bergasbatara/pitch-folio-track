export type AssetCategory = 'gedung' | 'kendaraan' | 'mesin' | 'tanah' | 'lainnya';
export type AssetType = 'tetap' | 'lancar';

export interface FixedAsset {
  id: string;
  name: string;
  assetType: AssetType;
  category: AssetCategory;
  acquisitionDate: string;
  acquisitionCost: number;
  usefulLifeMonths: number;
  residualValue: number;
  depreciationMethod: 'straight_line';
  createdAt: string;
  updatedAt: string;
  postedDepreciation?: number;
}

export type FixedAssetFormData = Omit<FixedAsset, 'id' | 'createdAt' | 'updatedAt' | 'postedDepreciation'>;

export const ASSET_TYPE_LABELS: Record<AssetType, string> = {
  tetap: 'Aset Tetap',
  lancar: 'Aset Lancar',
};

export const ASSET_USEFUL_LIFE: Record<AssetCategory, number> = {
  gedung: 240,
  kendaraan: 96,
  mesin: 48,
  tanah: 0,
  lainnya: 48,
};

export const ASSET_CATEGORY_LABELS: Record<AssetCategory, string> = {
  gedung: 'Gedung',
  kendaraan: 'Kendaraan',
  mesin: 'Mesin & Peralatan',
  tanah: 'Tanah',
  lainnya: 'Harta Lainnya',
};

export function getPostedAssetValues(asset: FixedAsset, asOf: string) {
  const acquired = asset.acquisitionDate.slice(0, 10) <= asOf;
  const cost = acquired ? asset.acquisitionCost : 0;
  const accumulatedDepreciation = asset.postedDepreciation ?? 0;
  return { cost, accumulatedDepreciation, bookValue: cost - accumulatedDepreciation };
}
