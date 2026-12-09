import { brand } from '@/lib/brand';
import { cn } from '@/lib/utils';

export function BrandMark({ className }: { className?: string }) {
  return (
    <img
      src={`${import.meta.env.BASE_URL}${brand.markPath}`}
      alt=""
      width={48}
      height={48}
      className={cn('h-12 w-12 shrink-0 object-contain', className)}
    />
  );
}
