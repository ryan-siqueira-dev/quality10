'use client';

import { useRouter } from 'next/navigation';
import { RefreshCwIcon, TriangleAlertIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function QueueError() {
  const router = useRouter();

  return (
    <div className="flex flex-col items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4">
      <div className="flex items-center gap-2 text-destructive">
        <TriangleAlertIcon />
        <p className="font-medium">Não foi possível carregar a fila de veículos.</p>
      </div>
      <Button variant="outline" size="sm" onClick={() => router.refresh()}>
        <RefreshCwIcon />
        Tentar novamente
      </Button>
    </div>
  );
}
