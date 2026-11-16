'use client';

import { useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';

export function VehiclePhoto({ path, alt }: { path: string; alt: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  function load() {
    setFailed(false);
    startTransition(async () => {
      try {
        const { data, error } = await createClient().storage
          .from('vehicle-photos')
          .createSignedUrl(path, 3600);
        if (error || !data?.signedUrl) {
          setFailed(true);
          return;
        }
        setUrl(data.signedUrl);
      } catch {
        setFailed(true);
      }
    });
  }

  if (url) {
    return (
      <img
        src={url}
        alt={alt}
        className="mt-3 block max-h-72 max-w-full rounded-md border border-border object-contain"
        onError={() => { setUrl(null); setFailed(true); }}
      />
    );
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" size="sm" disabled={pending} onClick={load}>
        {pending ? 'Carregando foto…' : failed ? 'Tentar carregar foto' : 'Ver foto'}
      </Button>
      {failed && <p role="status" className="text-xs text-fg-muted">A foto está indisponível no momento.</p>}
    </div>
  );
}
