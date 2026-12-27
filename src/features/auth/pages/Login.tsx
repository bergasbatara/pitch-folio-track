import { PasswordInput, passwordHelp, validPassword } from '../components/PasswordInput';
import { BrandMark } from '@/components/BrandMark';
import { brand } from '@/lib/brand';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useOnboarding } from '@/features/onboarding';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/use-toast';
import { Mail, User, LogIn } from 'lucide-react';

export default function Login({ initialTab = 'login',destination }: { destination?:string;initialTab?: 'login' | 'register' }) {
  const navigate = useNavigate();
  const { login, register } = useAuth();
  const { resetOnboarding } = useOnboarding();
  const { toast } = useToast();
  
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [registerEmail, setRegisterEmail] = useState('');
  const [registerPassword, setRegisterPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [registerName, setRegisterName] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    
    try {
      const success = await login(loginEmail.trim(), loginPassword);
      if (success) {
        toast({ title: 'Berhasil masuk', description: 'Selamat datang kembali!' });
        navigate(destination||'/', { replace: true });
      }
    } catch (error) {
      toast({ title: 'Gagal masuk', description: 'Email atau kata sandi salah', variant: 'destructive' });
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!registerName.trim() || !validPassword(registerPassword) || registerPassword !== confirmation) {
      const description = !registerName.trim() ? 'Masukkan nama lengkap.' :
        !validPassword(registerPassword) ? passwordHelp : 'Konfirmasi kata sandi tidak cocok.';
      toast({ title: 'Periksa data pendaftaran', description, variant: 'destructive' });
      return;
    }

    setIsLoading(true);
    
    try {
      await register(registerEmail.trim(), registerPassword, registerName.trim());
      resetOnboarding();
      toast({ title: 'Registrasi berhasil', description: 'Akun Anda telah dibuat' });
      navigate(destination||'/onboarding/welcome',{replace:true});
    } catch (error) {
      const description = error instanceof Error ? error.message : 'Registrasi gagal';
      toast({ title: 'Registrasi gagal', description, variant: 'destructive' });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <BrandMark className="mx-auto mb-2" />
          <p className="text-sm font-medium text-muted-foreground">{brand.name}</p>
          <CardTitle className="text-2xl font-bold">Selamat Datang</CardTitle>
          <CardDescription>Masuk atau buat akun untuk melanjutkan</CardDescription>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue={initialTab} className="w-full">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="login">Masuk</TabsTrigger>
              <TabsTrigger value="register">Daftar</TabsTrigger>
            </TabsList>
            
            <TabsContent value="login">
              <form onSubmit={handleLogin} className="space-y-4 mt-4">
                <div className="space-y-2">
                  <Label htmlFor="login-email">Email</Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="login-email"
                      type="email" autoComplete="email"
                      placeholder="email@example.com"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      className="pl-10"
                      required
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="login-password">Kata sandi</Label>
                  <PasswordInput id="login-password" label="kata sandi" autoComplete="current-password" minLength={6} value={loginPassword} onChange={(e) => setLoginPassword(e.target.value)} />
                </div>
                <div className="flex justify-end">
                  <Link
                    to="/forgot-password"
                    className="text-sm text-primary hover:underline font-medium"
                  >
                    Lupa kata sandi?
                  </Link>
                </div>
                <Button type="submit" className="w-full" disabled={isLoading}>
                  <LogIn className="mr-2 h-4 w-4" />
                  Masuk
                </Button>
              </form>
            </TabsContent>
            
            <TabsContent value="register">
              <form onSubmit={handleRegister} className="space-y-4 mt-4">
                <div className="space-y-2">
                  <Label htmlFor="register-name">Nama</Label>
                  <div className="relative">
                    <User className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="register-name" autoComplete="name"
                      type="text"
                      placeholder="Nama lengkap"
                      value={registerName}
                      onChange={(e) => setRegisterName(e.target.value)}
                      className="pl-10"
                      required
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="register-email">Email</Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="register-email"
                      type="email" autoComplete="email"
                      placeholder="email@example.com"
                      value={registerEmail}
                      onChange={(e) => setRegisterEmail(e.target.value)}
                      className="pl-10"
                      required
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="register-password">Kata sandi</Label>
                  <PasswordInput id="register-password" label="kata sandi" value={registerPassword} onChange={(e) => setRegisterPassword(e.target.value)} />
                  <p className="text-xs text-muted-foreground">
                    Minimum 8 karakter, harus mengandung huruf besar, huruf kecil, angka, dan simbol.
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="confirm-password">Konfirmasi kata sandi</Label>
                  <PasswordInput id="confirm-password" label="konfirmasi kata sandi" value={confirmation}
                    onChange={e => setConfirmation(e.target.value)} />
                </div>
                <Button type="submit" className="w-full" disabled={isLoading}>
                  Daftar
                </Button>
              </form>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}
