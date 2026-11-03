-- Cada operador pode enviar apenas fotos para sua própria pasta temporária.
create policy "manual vehicle photo upload" on storage.objects for insert to authenticated
with check (
  bucket_id = 'vehicle-photos'
  and (storage.foldername(name))[1] = 'manual'
  and (storage.foldername(name))[2] = auth.uid()::text
  and array_length(storage.foldername(name), 1) = 2
);

create policy "manual vehicle photo cleanup" on storage.objects for delete to authenticated
using (
  bucket_id = 'vehicle-photos'
  and (storage.foldername(name))[1] = 'manual'
  and (storage.foldername(name))[2] = auth.uid()::text
  and array_length(storage.foldername(name), 1) = 2
  and not exists (select 1 from public.vehicles where photo_path = name)
);

create function public.create_manual_photo_vehicle(p_photo_path text, p_predicted_delivery_at timestamptz)
returns uuid language plpgsql security definer set search_path = public, storage
as $$
declare v_vehicle_id uuid;
begin
  if auth.uid() is null then raise exception 'unauthorized'; end if;
  if p_predicted_delivery_at is null then raise exception 'delivery_time_required'; end if;
  if p_photo_path is null or (storage.foldername(p_photo_path))[1] is distinct from 'manual'
    or (storage.foldername(p_photo_path))[2] is distinct from auth.uid()::text
    or array_length(storage.foldername(p_photo_path), 1) is distinct from 2
    or not exists (select 1 from storage.objects where bucket_id = 'vehicle-photos' and name = p_photo_path)
  then raise exception 'invalid_photo'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_photo_path, 0));
  if exists (select 1 from public.vehicles where photo_path = p_photo_path) then raise exception 'photo_already_registered'; end if;
  insert into public.vehicles (photo_path, received_at, predicted_delivery_at, needs_review)
  values (p_photo_path, now(), p_predicted_delivery_at, true) returning id into v_vehicle_id;
  insert into public.vehicle_events (vehicle_id, type, payload, actor_id)
  values (v_vehicle_id, 'created_manual', '{}'::jsonb, auth.uid());
  insert into public.processing_jobs (type, payload)
  values ('ocr', jsonb_build_object('vehicleId', v_vehicle_id, 'mediaPath', p_photo_path));
  return v_vehicle_id;
end;
$$;
revoke all on function public.create_manual_photo_vehicle(text, timestamptz) from public, anon;
grant execute on function public.create_manual_photo_vehicle(text, timestamptz) to authenticated;
