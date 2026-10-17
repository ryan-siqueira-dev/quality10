'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { CarFrontIcon } from 'lucide-react';
import { loginSchema, signupSchema } from '@/lib/shared';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type Mode = 'login' | 'signup';

function signupErrorMessage(raw: string): string {
  const message = raw.toLowerCase();
  if (message.includes('already registered') || message.includes('already been registered')) {
    return 'Este e-mail já possui conta. Use a opção Entrar.';
  }
  if (message.includes('signups not allowed') || message.includes('signups')) {
    return 'Cadastro desabilitado. Peça ao administrador para criar seu usuário.';
  }
  if (message.includes('password')) {
    return 'A senha deve ter pelo menos 8 caracteres.';
  }
  if (message.includes('email')) {
    return 'E-mail inválido.';
  }
  return 'Não foi possível criar a conta. Tente novamente.';
}

export function LoginForm() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
    setInfo(null);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setInfo(null);

    const supabase = createClient();

    if (mode === 'signup') {
      const parsed = signupSchema.safeParse({ email, password, fullName: fullName.trim() || undefined });
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
        return;
      }
      setLoading(true);
      try {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: parsed.data.email,
          password: parsed.data.password,
          options: {
            data: parsed.data.fullName ? { full_name: parsed.data.fullName } : {},
          },
        });
        if (signUpError) {
          setError(signupErrorMessage(signUpError.message));
          return;
        }
        if (data.session) {
          toast.success('Conta criada! Bem-vindo.');
          router.replace('/');
          router.refresh();
          return;
        }
        setInfo('Conta criada. Confirme seu e-mail para entrar.');
      } catch {
        setError('Erro inesperado ao criar a conta. Tente novamente.');
      } finally {
        setLoading(false);
      }
      return;
    }

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
      return;
    }
    setLoading(true);
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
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
        <CardTitle className="text-xl font-semibold">
          {mode === 'login' ? 'Entrar no Quality 10' : 'Criar conta'}
        </CardTitle>
        <CardDescription>
          {mode === 'login'
            ? 'Acompanhe a operação da lavação'
            : 'Conta do primeiro usuário (vire administrador depois)'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          {mode === 'signup' ? (
            <div className="flex flex-col gap-2">
              <Label htmlFor="full-name">Nome (opcional)</Label>
              <Input
                id="full-name"
                autoComplete="name"
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
              />
            </div>
          ) : null}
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
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={8}
              required
            />
            {mode === 'signup' ? (
              <p className="text-xs text-fg-muted">Mínimo de 8 caracteres.</p>
            ) : null}
          </div>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          {info ? <p className="text-sm text-fg-muted">{info}</p> : null}
          <Button type="submit" className="w-full" disabled={loading}>
            {loading
              ? mode === 'signup'
                ? 'Criando conta…'
                : 'Entrando…'
              : mode === 'signup'
                ? 'Criar conta'
                : 'Entrar'}
          </Button>
          <button
            type="button"
            onClick={() => switchMode(mode === 'login' ? 'signup' : 'login')}
            className="text-sm text-accent-fg underline-offset-4 hover:underline"
          >
            {mode === 'login' ? 'Criar conta' : 'Já tenho conta — entrar'}
          </button>
        </form>
      </CardContent>
    </Card>
  );
}
