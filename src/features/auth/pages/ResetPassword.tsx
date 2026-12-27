import { PasswordInput, passwordHelp, validPassword } from '../components/PasswordInput';
import { BrandMark } from '@/components/BrandMark';
import { brand } from '@/lib/brand';
import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '../contexts/AuthContext';

export default function ResetPassword() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { resetPassword } = useAuth();
  const { toast } = useToast();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const token = searchParams.get('token');

  if (!token) {
    return <Navigate to="/forgot-password" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validPassword(newPassword)) {
      toast({title: 'Periksa kata sandi', description: passwordHelp, variant: 'destructive'});
      return;
    }
    if (newPassword !== confirmPassword) {
      toast({
        title: 'Kata sandi tidak cocok',
        description: 'Pastikan kata sandi baru dan konfirmasi kata sandi sama.',
        variant: 'destructive',
      });
      return;
    }

    setIsLoading(true);
    try {
      await resetPassword(token, newPassword);
      toast({
        title: 'Kata sandi berhasil diubah',
        description: 'Silakan masuk kembali dengan kata sandi baru Anda.',
      });
      navigate('/login');
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Terjadi kesalahan saat mengubah kata sandi.';
      toast({
        title: 'Gagal mengubah kata sandi',
        description: message,
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <BrandMark className="mx-auto mb-1" />
          <p className="text-sm font-medium text-muted-foreground">{brand.name}</p>
          <CardTitle className="text-2xl font-bold">Atur ulang kata sandi</CardTitle>
          <CardDescription>{passwordHelp}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="reset-password">Kata sandi baru</Label>
              <PasswordInput id="reset-password" label="kata sandi" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="reset-confirm-password">Konfirmasi kata sandi baru</Label>
              <PasswordInput id="reset-confirm-password" label="konfirmasi kata sandi" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
            </div>

            <Button type="submit" className="w-full" disabled={isLoading}>
              {isLoading ? 'Menyimpan...' : 'Simpan kata sandi baru'}
            </Button>
          </form>
        </CardContent>
        <CardFooter className="flex justify-center">
          <p className="text-sm text-muted-foreground">
            Butuh link baru?{' '}
            <Link to="/forgot-password" className="text-primary hover:underline font-medium">
              Minta tautan baru
            </Link>
          </p>
        </CardFooter>
      </Card>
    </div>
  );
}
