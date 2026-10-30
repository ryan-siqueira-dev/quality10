import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { LoginForm } from '@/app/login/login-form';

export default async function LoginPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) redirect('/');

  return (
    <main className="flex min-h-svh flex-col items-center bg-background safe-area-x safe-area-bottom pt-16">
      <LoginForm />
    </main>
  );
}
