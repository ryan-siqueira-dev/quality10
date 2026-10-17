import { redirect } from 'next/navigation';
import { loadAppHeader } from '@/lib/header';
import { AppHeader } from '@/components/app-header';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const header = await loadAppHeader();
  if (!header) redirect('/login');

  return (
    <div className="min-h-svh bg-background">
      <AppHeader {...header} />
      <main className="mx-auto flex w-full max-w-[1280px] flex-col gap-6 px-4 py-6 sm:px-6">
        {children}
      </main>
    </div>
  );
}
