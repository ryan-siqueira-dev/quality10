'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2Icon } from 'lucide-react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';

export function ShowroomButton() {
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function complete() {
    setBusy(true);
    try {
      const { error } = await createClient().rpc('complete_showroom');
      if (error) throw error;
      toast.success('Showroom concluído. Mensagem adicionada à fila de envio.');
      router.refresh();
    } catch {
      toast.error('Não foi possível concluir o showroom. Tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button onClick={complete} disabled={busy}>
      <CheckCircle2Icon />
      {busy ? 'Concluindo…' : 'Showroom feito'}
    </Button>
  );
}
