import { useState, type ComponentProps } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { Input } from '@/components/ui/input';

export const passwordHelp = 'Gunakan minimal 8 karakter dengan huruf besar, huruf kecil, angka, dan simbol.';
export const validPassword = (value: string) =>
  value.length >= 8 && /(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9])/.test(value);

export function PasswordInput({label, ...props}: ComponentProps<typeof Input> & {label: string}) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return <div className="relative">
    <Lock aria-hidden="true" className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground"/>
    <Input autoComplete="new-password" minLength={8} required {...props} type={visible ? 'text' : 'password'} className="px-10"/>
    <button type="button" aria-label={(visible ? 'Sembunyikan ' : 'Tampilkan ') + label}
      aria-controls={props.id} onClick={() => setVisible(!visible)}
      className="absolute inset-y-0 right-0 grid w-10 place-items-center rounded-md text-muted-foreground hover:text-foreground focus-visible:ring-2">
      <Icon className="size-4" aria-hidden="true"/>
    </button>
  </div>;
}
