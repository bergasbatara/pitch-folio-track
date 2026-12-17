import { DepreciationDialog } from "../components/DepreciationDialog";
import { useState } from 'react';
import { MainLayout } from '@/components/layout/MainLayout';
import { Button } from '@/components/ui/button';
import { Plus, Building2, Wallet, TrendingDown, Landmark } from 'lucide-react';
import { useFixedAssets } from '../hooks/useFixedAssets';
import { FixedAsset, FixedAssetFormData, getPostedAssetValues } from '../types';
import { AddAssetModal } from '../components/AddAssetModal';
import { AssetsTable } from '../components/AssetsTable';
import { useCompanyProfile } from '@/features/onboarding';
import { formatDateId, todayInputValue } from '@/shared/lib/date';
import { useErrorToast } from '@/shared/hooks/useErrorToast';
import { PageHeader, StatCard, EmptyState } from '@/shared';

const fmt = (v: number) => {
  const abs = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(Math.abs(v));
  return v < 0 ? `(${abs})` : abs;
};

export default function FixedAssets() {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editing, setEditing] = useState<FixedAsset | null>(null);
  const { company, error: companyError } = useCompanyProfile();
  const [asOf] = useState(todayInputValue);
  const { assets, refresh, addAsset, updateAsset, deleteAsset, error: assetsError } = useFixedAssets(company?.id, asOf);
  useErrorToast(companyError, 'Gagal memuat perusahaan');
  useErrorToast(assetsError, 'Gagal memuat aset');

  const handleSubmit = async (data: FixedAssetFormData) => {
    if (!company?.id) return;
    if (editing) { await updateAsset(editing.id, data); } else { await addAsset(data); }
    setEditing(null);
  };

  const handleEdit = (a: FixedAsset) => { setEditing(a); setIsModalOpen(true); };
  const handleClose = () => { setIsModalOpen(false); setEditing(null); };

  const { totalCost, totalDepreciation } = assets.reduce((totals, asset) => {
    const values = getPostedAssetValues(asset, asOf);
    totals.totalCost += values.cost;
    totals.totalDepreciation += values.accumulatedDepreciation;
    return totals;
  }, { totalCost: 0, totalDepreciation: 0 });

  return (
    <MainLayout>
      <div className="space-y-6">
        <PageHeader
          icon={Building2}
          title="Aset"
          description={`Nilai buku dan penyusutan tercatat per ${formatDateId(asOf)}`}
          tip="Catat setiap barang berharga milik usaha Anda seperti kendaraan, peralatan, atau gedung. Nilai buku mencakup penyusutan yang sudah diposting."
          action={
            <div className="flex flex-wrap gap-2">
              {company?.id && <DepreciationDialog companyId={company.id} refresh={refresh} />}
              <Button onClick={() => setIsModalOpen(true)} className="gap-2"><Plus className="h-4 w-4" />Tambah Aset</Button>
            </div>
          }
        />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <StatCard icon={Wallet} tone="primary" label="Total Nilai Perolehan" value={fmt(totalCost)} hint="Harga perolehan hingga tanggal laporan" />
          <StatCard icon={TrendingDown} tone="warning" label="Total Akum. Penyusutan" value={fmt(totalDepreciation)} hint="Penyusutan yang sudah diposting" />
          <StatCard icon={Landmark} tone="success" label="Total Nilai Buku" value={fmt(totalCost - totalDepreciation)} hint="Harga perolehan dikurangi penyusutan tercatat" />
        </div>
        <div className="bg-card rounded-xl border border-border p-6 shadow-[var(--shadow-card)]">
          <h2 className="text-lg font-semibold mb-4">Daftar Aset</h2>
          {assets.length === 0 ? (
            <EmptyState
              icon={Building2}
              title="Belum ada aset"
              description="Tambahkan aset pertama untuk mulai mencatat nilai perolehan."
              action={<Button onClick={() => setIsModalOpen(true)} className="gap-2"><Plus className="h-4 w-4" />Tambah Aset</Button>}
            />
          ) : (
            <AssetsTable assets={assets} asOf={asOf} onEdit={handleEdit} onDelete={deleteAsset} />
          )}
        </div>
      </div>
      <AddAssetModal isOpen={isModalOpen} onClose={handleClose} onSubmit={handleSubmit} editingAsset={editing} />
    </MainLayout>
  );
}
