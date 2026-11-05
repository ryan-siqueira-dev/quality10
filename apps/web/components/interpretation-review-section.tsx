import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { InterpretationReviews } from './interpretation-reviews';

const reviewSchema = z.object({
  id: z.string(), reason: z.string(), vehicle_id: z.string().nullable(), proposal: z.record(z.string(), z.unknown()),
  message_interpretation_jobs: z.object({ whatsapp_messages: z.object({ body: z.string().nullable(), media_path: z.string().nullable() }).nullable() }).nullable(),
});
const vehicleSchema = z.object({ id: z.string(), plate: z.string().nullable(), vin_suffix: z.string().nullable(), model: z.string().nullable(), color: z.string().nullable(), predicted_delivery_at: z.string().nullable(), notes: z.string().nullable() });

export async function InterpretationReviewSection({ timezone }: { timezone: string }) {
  const supabase = await createClient();
  const [reviewsResult, vehiclesResult, failedResult] = await Promise.all([
    supabase.from('message_interpretation_reviews').select('id, reason, vehicle_id, proposal, message_interpretation_jobs(whatsapp_messages(body, media_path))').eq('status', 'pending').order('created_at').limit(30),
    supabase.from('vehicles').select('id, plate, vin_suffix, model, color, predicted_delivery_at, notes').order('received_at', { ascending: false }).limit(100),
    supabase.from('message_interpretation_jobs').select('id, whatsapp_messages(body)').eq('status', 'failed').order('created_at').limit(30),
  ]);
  if (reviewsResult.error || vehiclesResult.error || failedResult.error) return null;
  const reviews = z.array(reviewSchema).safeParse(reviewsResult.data);
  const vehicles = z.array(vehicleSchema).safeParse(vehiclesResult.data);
  const failures = z.array(z.object({ id: z.string(), whatsapp_messages: z.object({ body: z.string().nullable() }).nullable() })).safeParse(failedResult.data);
  if (!reviews.success || !vehicles.success || !failures.success) return null;
  const linkedIds = [...new Set(reviews.data.map((review) => review.vehicle_id).filter((id): id is string => Boolean(id)))];
  const missingIds = linkedIds.filter((id) => !vehicles.data.some((vehicle) => vehicle.id === id));
  if (missingIds.length) {
    const linkedResult = await supabase.from('vehicles').select('id, plate, vin_suffix, model, color, predicted_delivery_at, notes').in('id', missingIds);
    const linked = z.array(vehicleSchema).safeParse(linkedResult.data);
    if (linked.success) vehicles.data.push(...linked.data);
  }
  const paths = [...new Set(reviews.data.map((row) => row.message_interpretation_jobs?.whatsapp_messages?.media_path).filter((path): path is string => Boolean(path)))];
  const urls = new Map<string, string>();
  if (paths.length) {
    const signed = await supabase.storage.from('vehicle-photos').createSignedUrls(paths, 3600);
    paths.forEach((path, index) => { const url = signed.data?.[index]?.signedUrl; if (url) urls.set(path, url); });
  }
  return <InterpretationReviews
    reviews={reviews.data.map((row) => ({ id: row.id, reason: row.reason, proposal: row.proposal, vehicleId: row.vehicle_id, message: row.message_interpretation_jobs?.whatsapp_messages?.body ?? null, imageUrl: urls.get(row.message_interpretation_jobs?.whatsapp_messages?.media_path ?? '') ?? null }))}
    vehicles={vehicles.data.map((vehicle) => ({ id: vehicle.id, label: [vehicle.plate ?? vehicle.vin_suffix ?? 'Sem identificação', vehicle.model].filter(Boolean).join(' — '), details: [vehicle.model, vehicle.color, vehicle.predicted_delivery_at ? new Date(vehicle.predicted_delivery_at).toLocaleString('pt-BR', { timeZone: timezone }) : null, vehicle.notes].filter(Boolean).join(' · ') }))}
    failures={failures.data.map((failure) => ({ id: failure.id, message: failure.whatsapp_messages?.body ?? null }))}
    timezone={timezone}
  />;
}
