'use client';

import { useRouter } from 'next/navigation';
import { RefreshCwIcon, TriangleAlertIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

export function QueueError() {
  const router = useRouter();

  return (
    <Alert variant="destructive">
      <TriangleAlertIcon />
      <AlertTitle>Não foi possível carregar a fila de veículos.</AlertTitle>
      <AlertDescription>Verifique sua conexão e tente novamente.</AlertDescription>
      <div className="col-start-2">
        <Button variant="outline" size="sm" onClick={() => router.refresh()}>
          <RefreshCwIcon />
          Tentar novamente
        </Button>
      </div>
    </Alert>
  );
}
