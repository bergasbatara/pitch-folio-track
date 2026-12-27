import { ReactNode } from 'react';
import { Sidebar } from './Sidebar';

interface MainLayoutProps {
  children: ReactNode;
  onAddMetric?: () => void;
}

export function MainLayout({ children, onAddMetric }: MainLayoutProps) {
  return (
    <div className="min-h-screen bg-background">
      <Sidebar onAddMetric={onAddMetric} />
      <main className="min-w-0 lg:pl-64">
        <div className="app-content min-w-0 p-4 sm:p-6 xl:p-8">{children}</div>
      </main>
    </div>
  );
}
