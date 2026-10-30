'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { startVehicleRefresh } from '@/lib/vehicle-refresh';

export function VehicleAutoRefresh({ realtime = false }: { realtime?: boolean }) {
  const router = useRouter();

  useEffect(() => {
    const visible = () => document.visibilityState === 'visible';
    const refreshIfVisible = () => {
      if (visible()) router.refresh();
    };
    const stopPolling = startVehicleRefresh(() => router.refresh(), visible);
    document.addEventListener('visibilitychange', refreshIfVisible);

    // The public viewer cannot read vehicles directly; it uses the same polling fallback.
    const supabase = realtime ? createClient() : null;
    const channel = supabase?.channel('vehicle-queue-refresh')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'vehicles' }, refreshIfVisible)
      .subscribe();

    return () => {
      stopPolling();
      document.removeEventListener('visibilitychange', refreshIfVisible);
      if (supabase && channel) void supabase.removeChannel(channel);
    };
  }, [realtime, router]);

  return null;
}
