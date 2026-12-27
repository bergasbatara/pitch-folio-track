import {canVisit} from '@/features/workspace/roles';
import { useEffect, useState } from 'react';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Menu } from 'lucide-react';
import { BrandMark } from '@/components/BrandMark';
import { brand } from '@/lib/brand';
import { Wallet, LayoutDashboard, TrendingUp, TrendingDown, Package, ShoppingCart, ShoppingBag, FileText, Settings, Plus, LogOut, User, Scale, ArrowRight, Calculator, CreditCard, BookOpen, Crown, Users, Truck, Building2, Receipt, ListTree, BookMarked, Lock, FileCheck, PieChart, LineChart, Sparkles, Brain, Headphones } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { usePlanAccess, PLAN_LABEL } from '@/features/subscription';

interface NavItem {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NavSection {
  label: string;
  items: NavItem[];
}

const sections: NavSection[] = [
  {
    label: 'Utama',
    items: [{ name: 'Dasbor', href: '/', icon: LayoutDashboard }],
  },
  {
    label: 'Transaksi',
    items: [
      { name: 'Penjualan', href: '/sales', icon: ShoppingCart },
      { name: 'Pembelian', href: '/purchases', icon: ShoppingBag },
      { name: 'Faktur & Umur Tagihan', href: '/faktur', icon: FileText },
    ],
  },
  {
    label: 'Data Master',
    items: [
      { name: 'Produk', href: '/products', icon: Package },
      { name: 'Persediaan', href: '/persediaan', icon: Package },
      { name: 'Pelanggan', href: '/pelanggan', icon: Users },
      { name: 'Pemasok', href: '/supplier', icon: Truck },
    ],
  },
  {
    label: 'Keuangan',
    items: [
      { name: 'Kas & Bank', href: '/kas-bank', icon: Wallet },
      { name: 'Rekonsiliasi Bank', href: '/rekonsiliasi-bank', icon: Building2 },
      { name: 'Piutang', href: '/piutang', icon: TrendingUp },
      { name: 'Utang', href: '/hutang', icon: TrendingDown },
      { name: 'Aset', href: '/aset-tetap', icon: Building2 },
      { name: 'Pajak', href: '/pajak', icon: Receipt },
      { name: 'Daftar Akun', href: '/akun', icon: ListTree },
      { name: 'Jurnal Umum', href: '/jurnal', icon: BookMarked },
      { name: 'Buku Besar', href: '/buku-besar', icon: BookOpen },
      { name: 'Neraca Saldo', href: '/neraca-saldo', icon: Scale },
      { name: 'Saldo Awal', href: '/liabilitas-ekuitas', icon: Scale },
    ],
  },
  {
    label: 'Laporan',
    items: [
      { name: 'Rekonsiliasi', href: '/rekonsiliasi', icon: Scale },
      { name: 'Laba Rugi', href: '/laba-rugi', icon: FileText },
      { name: 'Neraca', href: '/neraca', icon: Scale },
      { name: 'Arus Kas', href: '/arus-kas', icon: ArrowRight },
      { name: 'Ekuitas', href: '/ekuitas', icon: CreditCard },
      { name: 'HPP', href: '/hpp', icon: Calculator },
      { name: 'Catatan Keuangan', href: '/catatan-keuangan', icon: BookOpen },
    ],
  },
  {
    label: 'Profesional',
    items: [
      { name: 'Draft Audit', href: '/audit-draft', icon: FileCheck },
      { name: 'Rasio Keuangan', href: '/rasio-keuangan', icon: PieChart },
      { name: 'Analisis Tren', href: '/analisis-tren', icon: LineChart },
    ],
  },
  {
    label: 'Premium',
    items: [
      { name: 'Analisis Lanjutan', href: '/analisis-lanjutan', icon: Sparkles },
      { name: 'Modeling Keuangan', href: '/modeling-proyeksi', icon: Brain },
      { name: 'Konsultasi', href: '/konsultasi', icon: Headphones },
    ],
  },
  {
    label: 'Akun',
    items: [{name:'Tim dan perusahaan',href:'/tim',icon:Users},{name:'Impor dan ekspor',href:'/impor-data',icon:FileText},{ name: 'Langganan', href: '/langganan', icon: Crown }],
  },
];

interface SidebarProps {
  onAddMetric?: () => void;
}

export function Sidebar({ onAddMetric }: SidebarProps) {
  const location = useLocation();
  const { user, logout } = useAuth();
  const { role,hasAccess, requiredTierFor, isLoading } = usePlanAccess();

  const [open, setOpen] = useState(false);
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)');
    const close = () => { if (desktop.matches) setOpen(false); };
    desktop.addEventListener('change', close);
    return () => desktop.removeEventListener('change', close);
  }, []);

  const navigation = (
      <div className="flex h-full flex-col overflow-y-auto" onClick={event => {
        if ((event.target as Element).closest('a,button')) setOpen(false);
      }}>
        <Link to="/" className="flex h-20 shrink-0 items-center gap-3 border-b border-sidebar-border px-6 transition-colors hover:bg-sidebar-accent/50">
          <BrandMark className="h-10 w-10" />
          <span className="min-w-0 text-lg font-semibold leading-tight text-sidebar-foreground">{brand.name}</span>
        </Link>

        <nav aria-label="Navigasi utama" className="min-h-40 flex-1 space-y-5 px-3 py-4 overflow-y-auto">
          {sections.map(s=>({...s,items:s.items.filter(i=>canVisit(role,i.href))})).filter(s=>s.items.length).map((section) => (
            <div key={section.label} className="space-y-1">
              <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/40">
                {section.label}
              </p>
              {section.items.map((item) => {
                const isActive = location.pathname === item.href;
                const locked = !isLoading && !hasAccess(item.href);
                const tier = requiredTierFor(item.href);
                return (
                  <Link
                    key={item.name}
                    aria-current={isActive ? 'page' : undefined}
                    to={item.href}
                    className={`sidebar-link group ${isActive ? 'sidebar-link-active' : ''} ${locked ? 'opacity-60' : ''}`}
                    title={locked && tier ? `Memerlukan paket ${PLAN_LABEL[tier]}` : undefined}
                  >
                    <item.icon className="h-5 w-5" />
                    <span className="flex-1 truncate">{item.name}</span>
                    {locked && <Lock className="h-3.5 w-3.5 text-muted-foreground" />}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        {onAddMetric && (
          <div className="border-t border-sidebar-border p-4">
            <button onClick={onAddMetric} className="btn-primary w-full">
              <Plus className="h-4 w-4" />
              Tambah Metrik
            </button>
          </div>
        )}

        {user && (
          <div className="border-t border-sidebar-border p-3 space-y-2">
            <Link to="/profile" className="sidebar-link w-full">
              <User className="h-4 w-4" />
              <span className="truncate">{user.name}</span>
            </Link>
            <button onClick={logout} className="sidebar-link w-full text-destructive hover:text-destructive hover:bg-destructive/10">
              <LogOut className="h-5 w-5" />
              Keluar
            </button>
          </div>
        )}

        <div className="border-t border-sidebar-border p-3">
          {canVisit(role,"/settings")&&<Link to="/settings" className="sidebar-link">
            <Settings className="h-5 w-5" />
            Pengaturan
          </Link>}
        </div>
      </div>
  );
  return <>
    <aside className="fixed left-0 top-0 z-40 hidden h-dvh w-64 border-r border-sidebar-border bg-sidebar lg:block">{navigation}</aside>
    <header className="sticky top-0 z-30 flex items-center gap-3 border-b bg-background px-3 py-2 lg:hidden">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger className="grid size-11 place-items-center rounded-lg hover:bg-muted" aria-label="Buka menu">
          <Menu aria-hidden="true" />
        </SheetTrigger>
        <SheetContent side="left" aria-describedby={undefined} className="w-[min(20rem,92vw)] bg-sidebar p-0 text-sidebar-foreground">
          <SheetTitle className="sr-only">Menu utama</SheetTitle>
          {navigation}
        </SheetContent>
      </Sheet>
      <Link to="/" className="flex items-center gap-2 font-semibold"><BrandMark className="size-8"/>{brand.name}</Link>
    </header>
  </>;
}
