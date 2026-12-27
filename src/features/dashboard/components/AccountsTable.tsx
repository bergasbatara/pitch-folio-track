import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { AssetBalance } from '../useDashboardLedger';

const currency = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 });

export function AccountsTable({ accounts }: { accounts: AssetBalance[] }) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-base font-medium">Saldo Akun Aset</CardTitle></CardHeader>
      <CardContent className="max-h-72 overflow-auto" tabIndex={0} role="region" aria-label="Saldo akun · geser untuk melihat seluruh kolom">
        <table className="w-full text-sm">
          <thead><tr><th className="text-left">Akun</th><th className="text-right">Saldo Neto</th></tr></thead>
          <tbody>
            {accounts.map(account => (
              <tr key={account.code} className="border-t">
                <td className="py-3"><a className="text-primary hover:underline" href="/akun">({account.code}) {account.name}</a></td>
                <td className="text-right">{currency.format(account.balance)}</td>
              </tr>
            ))}
            {!accounts.length && <tr><td colSpan={2} className="py-3">Belum ada jurnal aset.</td></tr>}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
