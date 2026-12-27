import { useState } from 'react';
import { MainLayout } from '@/components/layout/MainLayout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Plus, Users, CreditCard, AlertCircle, Trash2, Banknote } from 'lucide-react';
import { useReceivables } from '../hooks/useReceivables';
import { useCompanyProfile } from '@/features/onboarding';
import { useErrorToast } from '@/shared/hooks/useErrorToast';
import { formatDateId, todayInputValue } from '@/shared/lib/date';

export default function Receivables() {
  const { company, error: companyError } = useCompanyProfile();
  const { receivables, addReceivable, deleteReceivable, getTotalReceivables, getPendingReceivables, recordPayment, isMutating, error: receivablesError } = useReceivables(company?.id);
  useErrorToast(companyError, 'Gagal memuat perusahaan');
  useErrorToast(receivablesError, 'Gagal memuat piutang');
  const [isOpen, setIsOpen] = useState(false);
  const [paymentDate, setPaymentDate] = useState(todayInputValue);
  const [accountCode, setAccountCode] = useState('1001');
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentTarget, setPaymentTarget] = useState<null | { id: string; amount: number; paidAmount: number; customerName: string }>(null);
  const [formData, setFormData] = useState({
    customerName: '',
    description: '',
    amount: '',
    dueDate: '',
    paidAmount: '0',
  });

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(value);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!company?.id) return;
    await addReceivable({
      customerName: formData.customerName,
      description: formData.description,
      amount: parseFloat(formData.amount),
      dueDate: formData.dueDate,
      paidAmount: parseFloat(formData.paidAmount || '0'),
    });
    setFormData({ customerName: '', description: '', amount: '', dueDate: '', paidAmount: '0' });
    setIsOpen(false);
  };

  const openPayment = (receivable: { id: string; amount: number; paidAmount: number; customerName: string }) => {
    setPaymentTarget(receivable);
    const remaining = Math.max(receivable.amount - receivable.paidAmount, 0);
    setPaymentAmount(remaining ? String(remaining) : '');
    setPaymentDate(todayInputValue());
    setAccountCode('1001');
    setPaymentOpen(true);
  };

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentTarget) return;
    const remaining = Math.max(paymentTarget.amount - paymentTarget.paidAmount, 0);
    const amount = Number(paymentAmount);
    if (!Number.isInteger(amount) || amount <= 0 || amount > remaining) return;
    try { await recordPayment(paymentTarget.id, amount, accountCode, paymentDate); } catch { return; }
    setPaymentOpen(false);
    setPaymentAmount('');
    setPaymentTarget(null);
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'voided': return <Badge variant="secondary">Dibatalkan</Badge>;
      case 'paid':
        return <Badge className="bg-emerald-500">Lunas</Badge>;
      case 'partial':
        return <Badge className="bg-yellow-500">Sebagian</Badge>;
      case 'overdue':
        return <Badge variant="destructive">Jatuh Tempo</Badge>;
      default:
        return <Badge variant="secondary">Tertunda</Badge>;
    }
  };

  return (
    <MainLayout>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-foreground">Piutang Usaha</h1>
            <p className="text-muted-foreground">Kelola piutang dari pelanggan Anda</p>
          </div>
          <Dialog open={isOpen} onOpenChange={setIsOpen}>
            <DialogTrigger asChild>
              <Button className="gap-2">
                <Plus className="h-4 w-4" />
                Tambah Piutang
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Tambah Piutang Baru</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="transaction-0">Nama Pelanggan</Label>
                  <Input id="transaction-0" value={formData.customerName} onChange={(e) => setFormData({ ...formData, customerName: e.target.value })} required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="transaction-1">Deskripsi</Label>
                  <Input id="transaction-1" value={formData.description} onChange={(e) => setFormData({ ...formData, description: e.target.value })} required />
                </div>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="transaction-2">Jumlah (Rp)</Label>
                    <Input id="transaction-2" type="number" step="1" min="1" value={formData.amount} onChange={(e) => setFormData({ ...formData, amount: e.target.value })} required />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="transaction-3">Jatuh Tempo</Label>
                    <Input id="transaction-3" type="date" value={formData.dueDate} onChange={(e) => setFormData({ ...formData, dueDate: e.target.value })} required />
                  </div>
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="outline" disabled={isMutating} onClick={() => setIsOpen(false)}>Batal</Button>
                <Button disabled={isMutating} type="submit">Simpan</Button>
              </div>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        <div className="grid md:grid-cols-3 gap-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                <CreditCard className="h-4 w-4" />
                Total Piutang
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">{formatCurrency(getTotalReceivables())}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                <Users className="h-4 w-4" />
                Jumlah Piutang
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">{receivables.length}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                <AlertCircle className="h-4 w-4" />
                Belum Lunas
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">{getPendingReceivables().length}</p>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Daftar Piutang</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Pelanggan</TableHead>
                  <TableHead>Deskripsi</TableHead>
                  <TableHead>Jumlah</TableHead>
                  <TableHead>Dibayar</TableHead>
                  <TableHead>Jatuh Tempo</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {receivables.map((receivable) => (
                  <TableRow key={receivable.id}>
                    <TableCell className="font-medium">{receivable.customerName}</TableCell>
                    <TableCell>{receivable.description}</TableCell>
                    <TableCell>{formatCurrency(receivable.amount)}</TableCell>
                    <TableCell>{formatCurrency(receivable.paidAmount)}</TableCell>
                    <TableCell>{formatDateId(receivable.dueDate)}</TableCell>
                    <TableCell>{getStatusBadge(receivable.status)}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={receivable.status === 'voided' || receivable.amount <= receivable.paidAmount}
                          onClick={() => openPayment(receivable)}
                          className="gap-2"
                        >
                          <Banknote className="h-4 w-4" />
                          Bayar
                        </Button>
                        <Button disabled={!!receivable.saleId || receivable.paidAmount > 0 || receivable.status === 'voided'} variant="ghost" size="icon" onClick={() => deleteReceivable(receivable.id)}>
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {receivables.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                      Belum ada data piutang
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      <Dialog open={paymentOpen} onOpenChange={setPaymentOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Catat Pembayaran Piutang</DialogTitle>
          </DialogHeader>
          <form onSubmit={handlePaymentSubmit} className="space-y-4">
            <div className="text-sm text-muted-foreground">
              {paymentTarget ? `Pelanggan: ${paymentTarget.customerName}` : ''}
            </div>
            <div className="space-y-2">
              <Label htmlFor="settlement-account">Akun pembayaran</Label>
              <select id="settlement-account" value={accountCode} onChange={e => setAccountCode(e.target.value)}
                className="h-10 w-full rounded-md border bg-background px-3 text-sm">
                <option value="1001">1001 · Kas</option>
                <option value="1002">1002 · Rekening Bank</option>
              </select>
              <Label htmlFor="paid-on">Tanggal pembayaran</Label>
              <Input id="paid-on" type="date" required max={todayInputValue()} value={paymentDate} onChange={e => setPaymentDate(e.target.value)} />
              <Label htmlFor="transaction-4">Jumlah Pembayaran (Rp)</Label>
              <Input id="transaction-4"
                type="number"
                max={paymentTarget ? paymentTarget.amount - paymentTarget.paidAmount : undefined}
                value={paymentAmount}
                onChange={(e) => setPaymentAmount(e.target.value)}
                min="1"
                step="1"
                required
              />
            </div>
            <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="outline" disabled={isMutating} onClick={() => setPaymentOpen(false)}>Batal</Button>
                <Button disabled={isMutating} type="submit">Simpan</Button>
              </div>
          </form>
        </DialogContent>
      </Dialog>
    </MainLayout>
  );
}
