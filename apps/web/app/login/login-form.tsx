'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { CarFrontIcon } from 'lucide-react';
import { loginSchema } from '@/lib/shared';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
      return;
    }

    setLoading(true);
    try {
      const { error: signInError } = await createClient().auth.signInWithPassword({
        email: parsed.data.email,
        password: parsed.data.password,
      });
      if (signInError) {
        setError('E-mail ou senha inválidos');
        toast.error('Não foi possível entrar. Verifique suas credenciais.');
        return;
      }
      toast.success('Bem-vindo!');
      router.replace('/');
      router.refresh();
    } catch {
      setError('Erro inesperado ao entrar. Tente novamente.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card className="w-full max-w-[340px] border-border shadow-[var(--shadow-resting)]">
      <CardHeader className="items-center gap-2 text-center">
        <span className="flex size-12 items-center justify-center rounded-full border border-border bg-canvas-subtle">
          <CarFrontIcon className="size-6 text-success" />
        </span>
        <CardTitle className="text-xl font-semibold">Entrar no Quality 10</CardTitle>
        <CardDescription>Acompanhe a operação da lavação</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">E-mail</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="password">Senha</Label>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={8}
              required
            />
          </div>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? 'Entrando…' : 'Entrar'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
