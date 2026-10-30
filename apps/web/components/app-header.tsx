'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ChevronDownIcon,
  LogOutIcon,
  MenuIcon,
  UserIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import type { ConnectionStatus, UserRole, WhatsAppMode } from '@quality10/shared';
import { connectionStatusLabel, roleLabel, whatsappModeLabel } from '@/lib/format';
import { createClient } from '@/lib/supabase/client';
import { ThemeToggle } from '@/components/theme-toggle';
import { OmodaLogo } from '@/components/omoda-logo';
import { Button } from '@/components/ui/button';

interface AppHeaderProps {
  businessName: string;
  userEmail: string;
  userRole: UserRole;
  connectionStatus: ConnectionStatus;
  whatsappMode: WhatsAppMode;
}

const NAV_ITEMS: { href: string; label: string; adminOnly?: boolean }[] = [
  { href: '/', label: 'Operação' },
  { href: '/relatorios', label: 'Relatórios' },
  { href: '/configuracoes', label: 'Configurações', adminOnly: true },
];

function connectionDot(status: ConnectionStatus): string {
  if (status === 'connected') return 'bg-success';
  if (status === 'connecting') return 'bg-attention';
  if (status === 'error') return 'bg-danger';
  return 'bg-neutral-emphasis';
}

function connectionText(status: ConnectionStatus): string {
  if (status === 'connected') return 'text-success';
  if (status === 'connecting') return 'text-attention';
  if (status === 'error') return 'text-danger';
  return 'text-fg-muted';
}

export function AppHeader({
  businessName,
  userEmail,
  userRole,
  connectionStatus,
  whatsappMode,
}: AppHeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signOut();
      if (error) {
        toast.error('Não foi possível sair. Tente novamente.');
        return;
      }
      router.replace('/login');
      router.refresh();
    } catch {
      toast.error('Não foi possível sair. Tente novamente.');
    } finally {
      setSigningOut(false);
    }
  }

  const visibleNav = NAV_ITEMS.filter((item) => !item.adminOnly || userRole === 'admin');

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-header safe-area-top">
      <div className="mx-auto flex h-16 max-w-[1280px] items-center gap-3 safe-area-x">
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-11 md:hidden"
          aria-label="Menu de navegação"
          aria-expanded={navOpen}
          onClick={() => setNavOpen((open) => !open)}
        >
          <MenuIcon />
        </Button>

        <Link href="/" aria-label="OMODA e JAECOO — Operação" className="flex items-center gap-2">
          <OmodaLogo />
          <span className="hidden text-sm font-medium text-fg-muted lg:inline">Gestão de lavação</span>
        </Link>

        <nav className="ml-4 hidden items-center gap-1 md:flex" aria-label="Navegação principal">
          {visibleNav.map((item) => {
            const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`relative rounded-md px-3 py-1.5 text-sm transition-colors ${
                  active
                    ? 'font-semibold text-fg-default after:absolute after:inset-x-3 after:-bottom-[13px] after:h-0.5 after:bg-accent-fg'
                    : 'text-fg-muted hover:bg-canvas-subtle hover:text-fg-default'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <div
            className={`hidden items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs font-medium sm:flex ${connectionText(connectionStatus)}`}
            title={`Estado do serviço de mensagens: ${connectionStatusLabel(connectionStatus)}`}
          >
            <span className={`size-2 rounded-full ${connectionDot(connectionStatus)}`} aria-hidden />
            {connectionStatusLabel(connectionStatus)}
            {whatsappMode === 'simulation' ? (
              <span className="rounded-full border border-border px-1.5 text-fg-muted">
                {whatsappModeLabel(whatsappMode)}
              </span>
            ) : null}
          </div>

          <ThemeToggle className="size-11 sm:size-10" />

          <div className="relative">
            <Button
              variant="ghost"
              size="sm"
              className="min-h-11 gap-1.5"
              onClick={() => setMenuOpen((open) => !open)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
            >
              <span className="flex size-6 items-center justify-center rounded-full bg-done text-xs font-semibold text-white">
                {userEmail.slice(0, 1).toUpperCase()}
              </span>
              <ChevronDownIcon className="size-3.5" />
            </Button>
            {menuOpen ? (
              <div
                role="menu"
                className="absolute end-0 z-50 mt-2 w-64 overflow-hidden rounded-md border border-border bg-popover shadow-[var(--shadow-overlay)]"
              >
                <div className="border-b border-border px-4 py-3">
                  <p className="truncate text-sm font-semibold text-fg-default">{userEmail}</p>
                  <p className="flex items-center gap-1 text-xs text-fg-muted">
                    <UserIcon className="size-3" />
                    {roleLabel(userRole)}
                    {businessName && businessName !== 'Quality 10' ? ` · ${businessName}` : ''}
                  </p>
                </div>
                <div className="p-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="w-full justify-start"
                    disabled={signingOut}
                    onClick={handleSignOut}
                  >
                    <LogOutIcon />
                    {signingOut ? 'Saindo…' : 'Sair'}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {navOpen ? (
        <nav className="border-t border-border bg-header safe-area-x py-2 md:hidden" aria-label="Navegação móvel">
          <div className="flex items-center gap-1.5 py-2 sm:hidden">
            <span className={`size-2 rounded-full ${connectionDot(connectionStatus)}`} aria-hidden />
            <span className={`text-xs font-medium ${connectionText(connectionStatus)}`}>
              WhatsApp: {connectionStatusLabel(connectionStatus)}
              {whatsappMode === 'simulation' ? ` · ${whatsappModeLabel(whatsappMode)}` : ''}
            </span>
          </div>
          {visibleNav.map((item) => {
            const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setNavOpen(false)}
                className={`block rounded-md px-3 py-3 text-sm ${
                  active
                    ? 'bg-canvas-subtle font-semibold text-fg-default'
                    : 'text-fg-muted hover:bg-canvas-subtle hover:text-fg-default'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      ) : null}
    </header>
  );
}
