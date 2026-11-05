-- New messages only; the trigger and message insert share a transaction.
alter table public.whatsapp_messages add column interpret_with_ai boolean not null default false;
create table public.message_interpretation_jobs (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null unique references public.whatsapp_messages(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'processing', 'done', 'failed')),
  attempts integer not null default 0,
  available_at timestamptz not null default now(),
  locked_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index message_interpretation_jobs_pending_idx on public.message_interpretation_jobs (available_at, created_at) where status in ('pending', 'processing');

create table public.message_interpretation_reviews (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.message_interpretation_jobs(id) on delete cascade,
  ordinal integer not null check (ordinal >= 0),
  vehicle_id uuid references public.vehicles(id) on delete set null,
  proposal jsonb not null,
  reason text not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (job_id, ordinal)
);
create index message_interpretation_reviews_pending_idx on public.message_interpretation_reviews (created_at) where status = 'pending';

alter table public.message_interpretation_jobs enable row level security;
alter table public.message_interpretation_reviews enable row level security;
revoke all on public.message_interpretation_jobs, public.message_interpretation_reviews from public, anon, authenticated;
grant select on public.message_interpretation_jobs, public.message_interpretation_reviews to authenticated;
grant all on public.message_interpretation_jobs, public.message_interpretation_reviews to service_role;
create policy interpretation_jobs_read on public.message_interpretation_jobs for select to authenticated using (auth.uid() is not null);
create policy interpretation_reviews_read on public.message_interpretation_reviews for select to authenticated using (auth.uid() is not null);

create function public.enqueue_message_interpretation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.interpret_with_ai and new.kind in ('image', 'text') then
    insert into public.message_interpretation_jobs(message_id) values (new.id) on conflict (message_id) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.enqueue_message_interpretation() from public, anon, authenticated;
create trigger enqueue_message_interpretation after insert on public.whatsapp_messages
for each row execute function public.enqueue_message_interpretation();

create function public.claim_message_interpretation_job(p_chat_jid text) returns setof public.message_interpretation_jobs
language sql security definer set search_path = public as $$
  update public.message_interpretation_jobs set status = 'processing', locked_at = now(), attempts = attempts + 1, updated_at = now()
  where id = (
    select id from public.message_interpretation_jobs
    where message_id in (select id from public.whatsapp_messages where chat_jid = p_chat_jid)
      and ((status = 'pending' and available_at <= now())
       or (status = 'processing' and locked_at < now() - interval '5 minutes'))
    order by created_at for update skip locked limit 1
  ) returning *;
$$;
revoke all on function public.claim_message_interpretation_job(text) from public, anon, authenticated;
grant execute on function public.claim_message_interpretation_job(text) to service_role;

-- The worker commits proposals and job completion together, so retries do not lose work.
create function public.finish_message_interpretation_job(p_job_id uuid, p_attempt integer, p_result jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  item jsonb;
  idx integer := 0;
  m public.whatsapp_messages%rowtype;
  v public.vehicles%rowtype;
  candidate_id uuid;
  candidate_count integer;
  plate_value text;
  vin_value text;
  suffix_value text;
  delivery_value timestamptz;
  review_reason text;
begin
  perform 1 from public.message_interpretation_jobs where id = p_job_id and status = 'processing' and attempts = p_attempt for update;
  if not found then raise exception 'stale_interpretation_job'; end if;
  if jsonb_typeof(p_result -> 'vehicles') is distinct from 'array' then raise exception 'invalid_interpretation_result'; end if;
  select m0.* into m from public.whatsapp_messages m0 join public.message_interpretation_jobs j on j.message_id = m0.id where j.id = p_job_id;
  -- Serialize identity checks with concurrent interpretations to prevent duplicate registrations.
  lock table public.vehicles in share row exclusive mode;
  for item in select value from jsonb_array_elements(p_result -> 'vehicles') loop
    review_reason := null;
    candidate_id := null;
    plate_value := nullif(upper(regexp_replace(coalesce(item ->> 'plate', ''), '[^A-Za-z0-9]', '', 'g')), '');
    vin_value := nullif(upper(regexp_replace(coalesce(item ->> 'vin', ''), '[^A-Za-z0-9]', '', 'g')), '');
    suffix_value := nullif(upper(regexp_replace(coalesce(item ->> 'vinSuffix', ''), '[^A-Za-z0-9]', '', 'g')), '');
    delivery_value := nullif(item ->> 'predictedDeliveryAt', '')::timestamptz;
    if coalesce((p_result ->> 'uncertain')::boolean, true) or coalesce((item ->> 'uncertain')::boolean, true) then review_reason := 'interpretação incerta'; end if;
    if item ->> 'action' not in ('upsert', 'ready') or (plate_value is not null and plate_value !~ '^([A-Z]{3}[0-9][A-Z][0-9]{2}|[A-Z]{3}[0-9]{4})$') or (vin_value is not null and vin_value !~ '^[A-HJ-NPR-Z0-9]{17}$') or (suffix_value is not null and suffix_value !~ '^[A-HJ-NPR-Z0-9]{4,8}$') or (vin_value is not null and suffix_value is not null and right(vin_value, length(suffix_value)) <> suffix_value) then review_reason := 'identificação inválida'; end if;
    select count(*), (array_agg(found.id))[1] into candidate_count, candidate_id from (
      select distinct vehicles.id from public.vehicles vehicles
      left join public.vehicle_messages vm on vm.vehicle_id = vehicles.id
      left join public.whatsapp_messages quoted on quoted.id = vm.message_id
      where (plate_value is not null and vehicles.plate = plate_value)
         or (vin_value is not null and vehicles.vin = vin_value)
         or (suffix_value is not null and right(vehicles.vin_suffix, length(suffix_value)) = suffix_value)
         or (m.kind = 'image' and vehicles.photo_message_id = m.id)
         or (m.quoted_message_key is not null and (vehicles.original_message_key = m.quoted_message_key or quoted.message_key = m.quoted_message_key))
    ) found;
    if candidate_count > 1 then review_reason := 'mais de um veículo corresponde'; end if;
    if candidate_count = 1 then
      select * into v from public.vehicles where id = candidate_id for update;
      if (plate_value is not null and v.plate is not null and plate_value <> v.plate)
        or (vin_value is not null and v.vin is not null and vin_value <> v.vin)
        or (suffix_value is not null and v.vin_suffix is not null and right(v.vin_suffix, length(suffix_value)) <> suffix_value)
        or (delivery_value is not null and v.predicted_delivery_at is not null and delivery_value <> v.predicted_delivery_at)
        or (nullif(item ->> 'model', '') is not null and v.model is not null and item ->> 'model' <> v.model)
        or (nullif(item ->> 'color', '') is not null and v.color is not null and item ->> 'color' <> v.color)
        or (nullif(item ->> 'notes', '') is not null and v.notes is not null and item ->> 'notes' <> v.notes) then review_reason := 'dados conflitantes'; end if;
    elsif candidate_count = 0 and suffix_value is not null and length(suffix_value) < 8 then
      review_reason := 'chassi parcial sem correspondência';
    elsif candidate_count = 0 and (item ->> 'action' = 'ready' or (plate_value is null and vin_value is null and suffix_value is null)) then
      review_reason := 'veículo não identificado';
    end if;
    if candidate_count = 1 and suffix_value is not null and length(suffix_value) < 8 and v.vin_suffix is null then review_reason := 'chassi parcial não verificado'; end if;
    if review_reason is not null then
      insert into public.message_interpretation_reviews(job_id, ordinal, vehicle_id, proposal, reason) values (p_job_id, idx, case when candidate_count = 1 then candidate_id end, item, review_reason) on conflict (job_id, ordinal) do nothing;
    elsif candidate_count = 0 then
      insert into public.vehicles (plate, plate_raw, plate_status, vin, vin_suffix, model, color, notes, received_at, predicted_delivery_at, photo_message_id, photo_path, original_message_key, needs_review)
      values (plate_value, plate_value, case when plate_value is null then 'unknown'::plate_status else 'ocr'::plate_status end, vin_value, suffix_value, nullif(item ->> 'model', ''), nullif(item ->> 'color', ''), nullif(item ->> 'notes', ''), m.message_ts, delivery_value, case when m.kind = 'image' then m.id end, case when m.kind = 'image' then m.media_path end, m.message_key, delivery_value is null) returning id into candidate_id;
      insert into public.vehicle_messages(vehicle_id, message_id, relation) values (candidate_id, m.id, 'related') on conflict do nothing;
      insert into public.vehicle_events(vehicle_id, type, payload) values (candidate_id, 'interpretation_applied', jsonb_build_object('job_id', p_job_id, 'action', item ->> 'action'));
    elsif item ->> 'action' = 'ready' then
      update public.vehicles set status = 'ready', completed_at = coalesce(completed_at, m.message_ts), whatsapp_send_status = null where id = candidate_id and status <> 'ready';
      if found then insert into public.vehicle_events(vehicle_id, type, payload) values (candidate_id, 'status_changed', jsonb_build_object('to', 'ready', 'source', 'whatsapp')); end if;
      update public.whatsapp_outbox set status = 'cancelled' where vehicle_id = candidate_id and status in ('pending', 'failed');
      insert into public.vehicle_messages(vehicle_id, message_id, relation) values (candidate_id, m.id, 'confirmation') on conflict do nothing;
      insert into public.vehicle_events(vehicle_id, type, payload) values (candidate_id, 'interpretation_applied', jsonb_build_object('job_id', p_job_id, 'action', 'ready'));
    else
      update public.vehicles set plate = coalesce(plate, plate_value), plate_raw = coalesce(plate_raw, plate_value), plate_status = case when plate is null and plate_value is not null then 'ocr'::plate_status else plate_status end, vin = coalesce(vin, vin_value), vin_suffix = coalesce(vin_suffix, case when length(suffix_value) = 8 then suffix_value end), model = coalesce(model, nullif(item ->> 'model', '')), color = coalesce(color, nullif(item ->> 'color', '')), notes = coalesce(notes, nullif(item ->> 'notes', '')), predicted_delivery_at = coalesce(predicted_delivery_at, delivery_value), original_message_key = case when photo_message_id is null and photo_path is null and m.kind = 'image' and m.media_path is not null then m.message_key else original_message_key end, photo_message_id = coalesce(photo_message_id, case when photo_path is null and m.kind = 'image' and m.media_path is not null then m.id end), photo_path = coalesce(photo_path, case when m.kind = 'image' then m.media_path end) where id = candidate_id;
      insert into public.vehicle_messages(vehicle_id, message_id, relation) values (candidate_id, m.id, 'related') on conflict do nothing;
      insert into public.vehicle_events(vehicle_id, type, payload) values (candidate_id, 'interpretation_applied', jsonb_build_object('job_id', p_job_id, 'action', item ->> 'action'));
    end if;
    idx := idx + 1;
  end loop;
  if idx = 0 and p_result ->> 'uncertain' = 'true' then
    insert into public.message_interpretation_reviews(job_id, ordinal, proposal, reason) values (p_job_id, 0, p_result, 'mensagem ambígua') on conflict (job_id, ordinal) do nothing;
  end if;
  update public.message_interpretation_jobs set status = 'done', locked_at = null, last_error = null, updated_at = now() where id = p_job_id;
end;
$$;
revoke all on function public.finish_message_interpretation_job(uuid, integer, jsonb) from public, anon, authenticated;
grant execute on function public.finish_message_interpretation_job(uuid, integer, jsonb) to service_role;

create function public.retry_message_interpretation_job(p_job_id uuid, p_attempt integer, p_error text)
returns void language sql security definer set search_path = public as $$
  update public.message_interpretation_jobs
  set status = case when attempts >= 5 then 'failed' else 'pending' end,
      available_at = now() + make_interval(secs => least(300, 5 * power(2, least(attempts, 6))::integer)),
      locked_at = null, last_error = left(p_error, 300), updated_at = now()
  where id = p_job_id and status = 'processing' and attempts = p_attempt;
$$;
revoke all on function public.retry_message_interpretation_job(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.retry_message_interpretation_job(uuid, integer, text) to service_role;

-- A human explicitly selects the vehicle and approves the displayed proposal.
create function public.resolve_message_interpretation_review(p_review_id uuid, p_accept boolean, p_vehicle_id uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  r public.message_interpretation_reviews%rowtype;
  m public.whatsapp_messages%rowtype;
  v public.vehicles%rowtype;
  plate_value text;
  vin_value text;
  suffix_value text;
  delivery_value timestamptz;
  vehicle_id_value uuid := p_vehicle_id;
begin
  if auth.uid() is null then raise exception 'unauthorized'; end if;
  select * into r from public.message_interpretation_reviews where id = p_review_id for update;
  if not found then raise exception 'review_not_found'; end if;
  if r.status <> 'pending' then raise exception 'review_already_decided'; end if;
  if p_accept is null then raise exception 'invalid_decision'; end if;
  if not p_accept then
    update public.message_interpretation_reviews set status = 'rejected', decided_by = auth.uid(), decided_at = now() where id = r.id;
    return null;
  end if;
  lock table public.vehicles in share row exclusive mode;
  select m0.* into m from public.whatsapp_messages m0 join public.message_interpretation_jobs j on j.message_id = m0.id where j.id = r.job_id;
  if coalesce(r.proposal ->> 'action', '') not in ('upsert', 'ready') then raise exception 'proposal_not_actionable'; end if;
  plate_value := nullif(upper(regexp_replace(coalesce(r.proposal ->> 'plate', ''), '[^A-Za-z0-9]', '', 'g')), '');
  vin_value := nullif(upper(regexp_replace(coalesce(r.proposal ->> 'vin', ''), '[^A-Za-z0-9]', '', 'g')), '');
  suffix_value := nullif(upper(regexp_replace(coalesce(r.proposal ->> 'vinSuffix', ''), '[^A-Za-z0-9]', '', 'g')), '');
  if plate_value is not null and plate_value !~ '^([A-Z]{3}[0-9][A-Z][0-9]{2}|[A-Z]{3}[0-9]{4})$' then raise exception 'invalid_plate'; end if;
  if vin_value is not null and vin_value !~ '^[A-HJ-NPR-Z0-9]{17}$' then raise exception 'invalid_vin'; end if;
  if suffix_value is not null and suffix_value !~ '^[A-HJ-NPR-Z0-9]{4,8}$' then raise exception 'invalid_vin_suffix'; end if;
  if vin_value is not null and suffix_value is not null and right(vin_value, length(suffix_value)) <> suffix_value then raise exception 'inconsistent_vin'; end if;
  if length(coalesce(r.proposal ->> 'notes', '')) > 2000 then raise exception 'notes_too_long'; end if;
  delivery_value := nullif(r.proposal ->> 'predictedDeliveryAt', '')::timestamptz;
  if vehicle_id_value is not null then
    select * into v from public.vehicles where id = vehicle_id_value for update;
    if not found then raise exception 'vehicle_not_found'; end if;
  elsif r.proposal ->> 'action' = 'ready' then
    raise exception 'vehicle_required';
  elsif plate_value is null and vin_value is null and suffix_value is null then
    raise exception 'identifier_required';
  end if;
  if suffix_value is not null and length(suffix_value) < 8 then
    if vin_value is not null then
      suffix_value := right(vin_value, 8);
    else
      if p_vehicle_id is null or v.vin_suffix is null or right(v.vin_suffix, length(suffix_value)) <> suffix_value then raise exception 'partial_vin_not_verified'; end if;
      suffix_value := null;
    end if;
  end if;
  if exists (select 1 from public.vehicles other where other.id is distinct from vehicle_id_value and ((plate_value is not null and other.plate = plate_value) or (vin_value is not null and other.vin = vin_value) or (suffix_value is not null and other.vin_suffix = suffix_value))) then
    raise exception 'identifier_already_registered';
  end if;
  if vehicle_id_value is null then
    insert into public.vehicles (plate, plate_raw, plate_status, vin, vin_suffix, model, color, notes, received_at, predicted_delivery_at, photo_message_id, photo_path, original_message_key, needs_review)
    values (plate_value, plate_value, case when plate_value is null then 'unknown'::plate_status else 'confirmed'::plate_status end, vin_value, suffix_value, nullif(r.proposal ->> 'model', ''), nullif(r.proposal ->> 'color', ''), nullif(r.proposal ->> 'notes', ''), m.message_ts, delivery_value, case when m.kind = 'image' then m.id end, case when m.kind = 'image' then m.media_path end, m.message_key, false)
    returning id into vehicle_id_value;
  elsif r.proposal ->> 'action' = 'ready' then
    update public.vehicles set status = 'ready', completed_at = coalesce(completed_at, m.message_ts), whatsapp_send_status = null where id = vehicle_id_value and status <> 'ready';
    if found then insert into public.vehicle_events(vehicle_id, type, payload, actor_id) values (vehicle_id_value, 'status_changed', jsonb_build_object('to', 'ready', 'source', 'whatsapp'), auth.uid()); end if;
    update public.whatsapp_outbox set status = 'cancelled' where vehicle_id = vehicle_id_value and status in ('pending', 'failed');
  else
    update public.vehicles set plate = coalesce(plate_value, plate), plate_raw = coalesce(plate_value, plate_raw), plate_status = case when plate_value is not null then 'confirmed'::plate_status else plate_status end,
      vin = coalesce(vin_value, vin), vin_suffix = coalesce(suffix_value, vin_suffix), model = coalesce(nullif(r.proposal ->> 'model', ''), model), color = coalesce(nullif(r.proposal ->> 'color', ''), color), notes = coalesce(nullif(r.proposal ->> 'notes', ''), notes), predicted_delivery_at = coalesce(delivery_value, predicted_delivery_at),
      original_message_key = case when photo_message_id is null and photo_path is null and m.kind = 'image' and m.media_path is not null then m.message_key else original_message_key end, photo_message_id = coalesce(photo_message_id, case when photo_path is null and m.kind = 'image' and m.media_path is not null then m.id end), photo_path = coalesce(photo_path, case when m.kind = 'image' then m.media_path end)
    where id = vehicle_id_value;
  end if;
  insert into public.vehicle_messages(vehicle_id, message_id, relation) values (vehicle_id_value, m.id, 'related') on conflict do nothing;
  insert into public.vehicle_events(vehicle_id, type, payload, actor_id) values (vehicle_id_value, 'interpretation_reviewed', jsonb_build_object('review_id', r.id, 'message_id', m.id, 'action', r.proposal ->> 'action'), auth.uid());
  update public.message_interpretation_reviews set status = 'accepted', vehicle_id = vehicle_id_value, decided_by = auth.uid(), decided_at = now() where id = r.id;
  return vehicle_id_value;
end;
$$;
revoke all on function public.resolve_message_interpretation_review(uuid, boolean, uuid) from public, anon;
grant execute on function public.resolve_message_interpretation_review(uuid, boolean, uuid) to authenticated;

create function public.message_interpretation_ready() returns boolean
language sql stable security definer set search_path = public, pg_catalog as $$
  select exists (select 1 from pg_catalog.pg_trigger where tgname = 'enqueue_message_interpretation' and tgrelid = 'public.whatsapp_messages'::regclass and tgenabled in ('O', 'A'));
$$;
revoke all on function public.message_interpretation_ready() from public, anon, authenticated;
grant execute on function public.message_interpretation_ready() to service_role;

alter table public.message_interpretation_jobs add column retried_by uuid references auth.users(id), add column retried_at timestamptz;
create function public.retry_failed_message_interpretation_job(p_job_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'unauthorized'; end if;
  update public.message_interpretation_jobs set status = 'pending', attempts = 0, available_at = now(), locked_at = null, last_error = null, retried_by = auth.uid(), retried_at = now(), updated_at = now()
  where id = p_job_id and status = 'failed';
  if not found then raise exception 'failed_job_not_found'; end if;
end;
$$;
revoke all on function public.retry_failed_message_interpretation_job(uuid) from public, anon;
grant execute on function public.retry_failed_message_interpretation_job(uuid) to authenticated;
