'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';

interface DeleteVehicleButtonProps {
  vehicleId: string;
  photoPath: string | null;
}

export function DeleteVehicleButton({ vehicleId, photoPath }: DeleteVehicleButtonProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function handleDelete() {
    if (!window.confirm('Excluir este veículo? Esta ação não pode ser desfeita.')) return;
    setBusy(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc('delete_vehicle', { p_vehicle_id: vehicleId });
      if (error) {
        toast.error(`Não foi possível excluir o veículo: ${error.message}`);
        return;
      }
      if (photoPath) {
        await supabase.storage.from('vehicle-photos').remove([photoPath]);
      }
      toast.success('Veículo excluído.');
      router.push('/');
      router.refresh();
    } catch {
      toast.error('Não foi possível excluir o veículo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      type="button"
      size="sm"
      variant="destructive"
      onClick={handleDelete}
      disabled={busy}
    >
      {busy ? 'Excluindo…' : 'Excluir veículo'}
    </Button>
  );
}