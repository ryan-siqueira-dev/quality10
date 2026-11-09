'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2Icon } from 'lucide-react';
import { toast } from 'sonner';
import type { VehicleStatus } from '@quality10/shared';
import { createClient } from '@/lib/supabase/client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

interface QueueActionsProps {
  vehicleId: string;
  status: VehicleStatus;
}

export function QueueActions({ vehicleId, status }: QueueActionsProps) {
  const router = useRouter();
  const [busy, setBusy] = useState<'ready' | 'silent' | null>(null);

  async function markReady(notify = true) {
    setBusy(notify ? 'ready' : 'silent');
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc(notify ? 'mark_vehicle_ready' : 'mark_vehicle_ready_without_notification', { p_vehicle_id: vehicleId });
      if (error) {
        toast.error(`Não foi possível marcar como pronto: ${error.message}`);
        return;
      }
      toast.success(notify ? 'Veículo marcado como pronto.' : 'Veículo pronto. Envio não necessário.');
      router.refresh();
    } catch {
      toast.error('Não foi possível marcar como pronto.');
    } finally {
      setBusy(null);
    }
  }

  if (status === 'ready') {
    return (
      <Badge variant="success">
        <CheckCircle2Icon />
        Pronto
      </Badge>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" onClick={() => void markReady()} disabled={busy !== null} aria-label="Marcar como pronto">
        <CheckCircle2Icon />
        {busy === 'ready' ? 'Marcando…' : 'Marcar como pronto'}
      </Button>
      <Button size="sm" variant="outline" onClick={() => void markReady(false)} disabled={busy !== null}>
        {busy === 'silent' ? 'Marcando…' : 'Pronto sem avisar'}
      </Button>
    </div>
  );
}
