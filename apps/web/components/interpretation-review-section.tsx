import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { InterpretationReviews, type ReviewVehicle } from './interpretation-reviews';

const reviewSchema = z.object({
  id: z.string(), reason: z.string(), vehicle_id: z.string().nullable(), proposal: z.record(z.string(), z.unknown()),
  message_interpretation_jobs: z.object({ whatsapp_messages: z.object({ chat_jid: z.string(), body: z.string().nullable(), media_path: z.string().nullable() }).nullable() }).nullable(),
});
const vehicleSchema = z.object({ id: z.string(), plate: z.string().nullable(), vin_suffix: z.string().nullable(), model: z.string().nullable(), color: z.string().nullable(), predicted_delivery_at: z.string().nullable(), notes: z.string().nullable() });

export async function InterpretationReviewSection({ timezone }: { timezone: string }) {
  const supabase = await createClient();
  const [reviewsResult, failedResult] = await Promise.all([
    supabase.from('message_interpretation_reviews').select('id, reason, vehicle_id, proposal, message_interpretation_jobs(whatsapp_messages(chat_jid, body, media_path))').eq('status', 'pending').order('created_at').limit(30),
    supabase.from('message_interpretation_jobs').select('id, whatsapp_messages(body)').eq('status', 'failed').order('created_at').limit(30),
  ]);
  if (reviewsResult.error || failedResult.error) return null;
  const reviews = z.array(reviewSchema).safeParse(reviewsResult.data);
  const failures = z.array(z.object({ id: z.string(), whatsapp_messages: z.object({ body: z.string().nullable() }).nullable() })).safeParse(failedResult.data);
  if (!reviews.success || !failures.success) return null;

  const suggestions = new Map<string, Set<string>>();
  for (const review of reviews.data) {
    const group = review.message_interpretation_jobs?.whatsapp_messages?.chat_jid;
    if (!group) continue;
    const ids = suggestions.get(group) ?? new Set<string>();
    if (review.vehicle_id) ids.add(review.vehicle_id);
    suggestions.set(group, ids);
  }
  const vehiclesByGroup: Record<string, ReviewVehicle[]> = {};
  await Promise.all([...suggestions].map(async ([group, suggestedIds]) => {
    const result = await supabase.rpc('interpretation_review_vehicle_candidates', {
      p_chat_jid: group, p_suggested_ids: [...suggestedIds],
    }).select('id, plate, vin_suffix, model, color, predicted_delivery_at, notes').limit(100);
    const vehicles = z.array(vehicleSchema).safeParse(result.data);
    if (result.error || !vehicles.success) return;
    vehiclesByGroup[group] = vehicles.data.map((vehicle) => ({
      id: vehicle.id,
      label: [vehicle.plate ?? vehicle.vin_suffix ?? 'Sem identificação', vehicle.model].filter(Boolean).join(' — '),
      details: [vehicle.model, vehicle.color, vehicle.predicted_delivery_at ? new Date(vehicle.predicted_delivery_at).toLocaleString('pt-BR', { timeZone: timezone }) : null, vehicle.notes].filter(Boolean).join(' · '),
    }));
  }));
  const paths = [...new Set(reviews.data.map((row) => row.message_interpretation_jobs?.whatsapp_messages?.media_path).filter((path): path is string => Boolean(path)))];
  const urls = new Map<string, string>();
  if (paths.length) {
    const signed = await supabase.storage.from('vehicle-photos').createSignedUrls(paths, 3600);
    paths.forEach((path, index) => { const url = signed.data?.[index]?.signedUrl; if (url) urls.set(path, url); });
  }
  return <InterpretationReviews
    reviews={reviews.data.map((row) => {
      const message = row.message_interpretation_jobs?.whatsapp_messages;
      const group = message?.chat_jid ?? '';
      const hasCandidate = vehiclesByGroup[group]?.some((vehicle) => vehicle.id === row.vehicle_id);
      return {
        id: row.id, group, reason: row.reason, proposal: row.proposal, vehicleId: hasCandidate ? row.vehicle_id : null,
        message: message?.body ?? null, imageUrl: urls.get(message?.media_path ?? '') ?? null,
      };
    })}
    vehiclesByGroup={vehiclesByGroup}
    failures={failures.data.map((failure) => ({ id: failure.id, message: failure.whatsapp_messages?.body ?? null }))}
    timezone={timezone}
  />;
}
