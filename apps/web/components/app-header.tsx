'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ChevronDownIcon, LogOutIcon, UserIcon } from 'lucide-react';
import { toast } from 'sonner';
import type { ConnectionStatus, UserRole, WhatsAppMode } from '@quality10/shared';
import { connectionStatusLabel, roleLabel, whatsappModeLabel } from '@/lib/format';
import { createClient } from '@/lib/supabase/client';
import { Badge } from '@/components/ui/badge';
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

function connectionVariant(status: ConnectionStatus): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (status === 'connected') return 'default';
  if (status === 'error') return 'destructive';
  return 'secondary';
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

  return (
    <header className="border-b bg-background">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h1 className="text-lg font-semibold">Quality 10 — Gestão da Lavação</h1>
            <p className="text-xs text-muted-foreground">
              {businessName && businessName !== 'Quality 10' ? businessName : 'Operação do dia'}
            </p>
          </div>
          <Badge variant={connectionVariant(connectionStatus)}>
            WhatsApp: {connectionStatusLabel(connectionStatus)}
            {whatsappMode === 'simulation' ? ` · ${whatsappModeLabel(whatsappMode)}` : ''}
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          <nav className="flex flex-wrap items-center gap-1">
            {NAV_ITEMS.filter((item) => !item.adminOnly || userRole === 'admin').map((item) => {
              const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-md px-3 py-1.5 text-sm transition-colors ${
                    active
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
          <div className="relative">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setMenuOpen((open) => !open)}
              aria-expanded={menuOpen}
            >
              <UserIcon />
              <span className="max-w-32 truncate">{userEmail}</span>
              <ChevronDownIcon />
            </Button>
            {menuOpen ? (
              <div className="absolute end-0 z-50 mt-1 w-56 rounded-md border bg-popover p-2 shadow-md">
                <p className="truncate px-2 py-1 text-sm font-medium">{userEmail}</p>
                <p className="px-2 pb-2 text-xs text-muted-foreground">{roleLabel(userRole)}</p>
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
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}
