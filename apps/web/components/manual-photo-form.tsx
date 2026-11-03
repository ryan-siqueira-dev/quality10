'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { photoDeliveryTime } from '@/lib/manual-photo';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function ManualPhotoForm({ timezone }: { timezone: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [time, setTime] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (!photo || !['image/jpeg', 'image/png', 'image/webp'].includes(photo.type)) {
      setError('Escolha uma foto JPEG, PNG ou WebP.'); return;
    }
    if (photo.size > 15 * 1024 * 1024) { setError('A foto deve ter no máximo 15 MB.'); return; }
    const delivery = photoDeliveryTime(time, new Date(), timezone);
    if (!delivery) { setError('Informe um horário de entrega válido.'); return; }
    setLoading(true);
    try {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setError('Sua sessão expirou. Entre novamente.'); return; }
      const path = `manual/${user.id}/${crypto.randomUUID()}`;
      const { error: uploadError } = await supabase.storage.from('vehicle-photos').upload(path, photo, { contentType: photo.type });
      if (uploadError) { setError('Não foi possível enviar a foto. Tente novamente.'); return; }
      const { error: rpcError } = await supabase.rpc('create_manual_photo_vehicle', {
        p_photo_path: path, p_predicted_delivery_at: delivery,
      });
      if (rpcError) {
        await supabase.storage.from('vehicle-photos').remove([path]);
        setError('Não foi possível cadastrar o veículo. Tente novamente.'); return;
      }
      setPhoto(null); setTime(''); setOpen(false);
      toast.success('Veículo adicionado. A foto será analisada automaticamente.');
      router.refresh();
    } catch { setError('Não foi possível concluir o cadastro. Verifique a fila antes de tentar novamente.'); }
    finally { setLoading(false); }
  }

  return <div>
    <Button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="manual-photo-form">{open ? 'Cancelar foto' : 'Adicionar veículo por foto'}</Button>
    {open ? <form id="manual-photo-form" onSubmit={submit} className="mt-3 flex flex-col gap-3 rounded-md border border-border bg-card p-4">
      <div className="flex flex-col gap-1.5"><Label htmlFor="manual-photo">Foto do veículo</Label><Input id="manual-photo" type="file" accept="image/jpeg,image/png,image/webp" required onChange={(event) => setPhoto(event.target.files?.[0] ?? null)} /></div>
      <div className="flex flex-col gap-1.5"><Label htmlFor="manual-photo-time">Horário de entrega</Label><Input id="manual-photo-time" type="time" required value={time} onChange={(event) => setTime(event.target.value)} /><p className="text-xs text-fg-muted">Fuso: {timezone}. Horários já passados podem ser considerados para amanhã, como no WhatsApp.</p></div>
      <p className="text-sm text-fg-muted">A foto será analisada automaticamente. Se a identificação não for confiável, o veículo ficará sinalizado para revisão.</p>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      <div><Button type="submit" disabled={loading}>{loading ? 'Enviando…' : 'Adicionar à fila'}</Button></div>
    </form> : null}
  </div>;
}
