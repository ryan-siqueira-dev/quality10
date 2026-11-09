'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';

export interface InterpretationReview {
  group: string;
  id: string;
  reason: string;
  proposal: Record<string, unknown>;
  message: string | null;
  vehicleId: string | null;
  imageUrl: string | null;
}
export interface ReviewVehicle { id: string; label: string; details: string }
export interface FailedInterpretation { id: string; message: string | null }

const fields: Array<[string, string]> = [
  ['plate', 'Placa'], ['vin', 'Chassi'], ['vinSuffix', 'Final do chassi'],
  ['model', 'Modelo'], ['color', 'Cor'], ['predictedDeliveryAt', 'Previsão'], ['notes', 'Observações'],
];

export function InterpretationReviews({ reviews, vehiclesByGroup, failures, timezone }: { reviews: InterpretationReview[]; vehiclesByGroup: Record<string, ReviewVehicle[]>; failures: FailedInterpretation[]; timezone: string }) {
  const router = useRouter();
  const [selection, setSelection] = useState<Record<string, string>>({});
  const [suffixes, setSuffixes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  if (!reviews.length && !failures.length) return null;

  async function resolve(review: InterpretationReview, accept: boolean) {
    const selected = selection[review.id] ?? review.vehicleId ?? '';
    if (accept && !selected) { toast.error('Selecione um veículo ou escolha cadastrar um novo.'); return; }
    setBusy(review.id);
    try {
      const { error } = await createClient().rpc('resolve_message_interpretation_review_with_suffix', {
        p_review_id: review.id, p_accept: accept, p_vehicle_id: selected === 'new' || !accept ? null : selected,
        p_vin_suffix: suffixes[review.id]?.trim() || null,
      });
      if (error) {
        const description = error.message.includes('identifier_already_registered') ? 'Já existe veículo com essa identificação. Selecione-o na lista.'
          : error.message.includes('partial_vin_not_verified') ? 'Para cadastrar um veículo, informe os últimos 8 caracteres do chassi; ou selecione um veículo correspondente.'
          : error.message.includes('vehicle_group_mismatch') ? 'Escolha um veículo do mesmo grupo da mensagem.'
          : error.message.includes('identifier_required') ? 'A sugestão não contém placa ou chassi suficientes para criar um veículo.'
          : error.message.includes('invalid_') ? 'A identificação sugerida é inválida. Confira a mensagem original.'
          : 'Confira os dados e tente novamente.';
        toast.error(`Não foi possível registrar a revisão. ${description}`);
        return;
      }
      toast.success(accept ? 'Sugestão aplicada.' : 'Sugestão descartada.');
      router.refresh();
    } catch { toast.error('Não foi possível registrar a revisão.'); }
    finally { setBusy(null); }
  }

  async function retry(jobId: string) {
    setBusy(jobId);
    try {
      const { error } = await createClient().rpc('retry_failed_message_interpretation_job', { p_job_id: jobId });
      if (error) { toast.error('Não foi possível repetir a interpretação.'); return; }
      toast.success('Mensagem enviada para nova tentativa.');
      router.refresh();
    } catch { toast.error('Não foi possível repetir a interpretação.'); }
    finally { setBusy(null); }
  }

  return (
    <section aria-labelledby="interpretation-review-title" className="rounded-md border border-border bg-card p-4">
      <h2 id="interpretation-review-title" className="text-base font-semibold">Mensagens para revisão</h2>
      {failures.map((failure) => <div key={failure.id} className="mt-3 space-y-2 border-t border-border pt-3 text-sm">
        <p className="font-medium text-danger">Não foi possível interpretar esta mensagem.</p>
        <p className="whitespace-pre-wrap text-fg-muted">{failure.message || 'Mensagem com imagem ou sem texto.'}</p>
        <Button type="button" variant="outline" disabled={busy !== null} onClick={() => void retry(failure.id)}>Tentar novamente</Button>
      </div>)}
      <ul className="mt-3 space-y-4">
        {reviews.map((review) => {
          const vehicles = vehiclesByGroup[review.group] ?? [];
          const action = review.proposal.action;
          const actionable = action === 'upsert' || action === 'ready';
          return <li key={review.id} className="space-y-2 border-t border-border pt-3 text-sm">
            <p className="font-medium">{action === 'ready' ? 'Conclusão sugerida' : actionable ? 'Dados sugeridos' : 'Mensagem ambígua'}</p>
            <p className="text-xs text-fg-muted">{review.reason}</p>
            <p className="whitespace-pre-wrap text-fg-muted">{review.message || 'Mensagem com imagem ou sem texto.'}</p>
            {review.imageUrl && <a href={review.imageUrl} target="_blank" rel="noreferrer"><img src={review.imageUrl} alt="Imagem original enviada no WhatsApp" className="max-h-48 rounded-md object-contain" /></a>}
            <dl className="flex flex-wrap gap-x-4 gap-y-1">
              {fields.map(([key, label]) => typeof review.proposal[key] === 'string' && review.proposal[key] ? <div key={key}><dt className="inline font-medium">{label}: </dt><dd className="inline">{key === 'predictedDeliveryAt' ? new Date(review.proposal[key] as string).toLocaleString('pt-BR', { timeZone: timezone }) : String(review.proposal[key])}</dd></div> : null)}
            </dl>
            {actionable && (action === 'upsert' || typeof review.proposal.vinSuffix === 'string') && <label className="flex flex-col gap-1">Final do chassi
              <input value={suffixes[review.id] ?? (typeof review.proposal.vinSuffix === 'string' ? review.proposal.vinSuffix : '')} onChange={(event) => setSuffixes((current) => ({ ...current, [review.id]: event.target.value.toUpperCase() }))} maxLength={8} className="min-h-10 rounded-md border border-border bg-background px-2" />
              <span className="text-xs text-fg-muted">Confira os últimos 8 caracteres para cadastrar um novo veículo.</span>
            </label>}
            {actionable && <label className="flex flex-col gap-1">Veículo
              <select aria-label="Veículo para a sugestão" value={selection[review.id] ?? review.vehicleId ?? ''} onChange={(event) => setSelection((current) => ({ ...current, [review.id]: event.target.value }))} className="min-h-10 rounded-md border border-border bg-background px-2">
                <option value="">Selecione um veículo</option>
                {action !== 'ready' && <option value="new">Cadastrar novo veículo</option>}
                {vehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.label}</option>)}
              </select>
            </label>}
            {vehicles.find((vehicle) => vehicle.id === (selection[review.id] ?? review.vehicleId))?.details && <p className="text-fg-muted">Dados atuais: {vehicles.find((vehicle) => vehicle.id === (selection[review.id] ?? review.vehicleId))?.details}</p>}
            <div className="flex flex-wrap gap-2">
              {actionable && <Button type="button" disabled={busy !== null} onClick={() => void resolve(review, true)}>Confirmar</Button>}
              <Button type="button" variant="outline" disabled={busy !== null} onClick={() => void resolve(review, false)}>Descartar</Button>
            </div>
          </li>;
        })}
      </ul>
    </section>
  );
}
