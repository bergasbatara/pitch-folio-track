import { Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { brand } from '@/lib/brand';

export function FundraisingContact() {
  const email = import.meta.env.VITE_FUNDRAISING_EMAIL?.trim();
  if (!email || !/^[a-z0-9_+.-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email)) return null;

  const subject = encodeURIComponent(`Pertanyaan penggalangan dana - ${brand.name}`);

  return (
    <Button asChild variant="outline" className="shrink-0 gap-2">
      <a href={`mailto:${email}?subject=${subject}`}>
        <Mail className="h-4 w-4" aria-hidden="true" />
        Hubungi Tim Penggalangan Dana
      </a>
    </Button>
  );
}
