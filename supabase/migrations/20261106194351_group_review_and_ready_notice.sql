-- A legacy vehicle with no known group can still be selected by an operator.
-- Keep an older suggested vehicle inside the panel's bounded result set.
create function public.interpretation_review_vehicle_candidates(
  p_chat_jid text, p_suggested_ids uuid[] default '{}'
) returns setof public.vehicles
language sql stable security invoker as $$
  select v.*
  from public.vehicles v
  where p_chat_jid is not null
    and not exists (
      select 1 from public.whatsapp_messages m
      where (m.message_key = v.original_message_key or m.id = v.photo_message_id)
        and m.chat_jid <> p_chat_jid
    )
    and not exists (
      select 1 from public.vehicle_messages vm
      join public.whatsapp_messages m on m.id = vm.message_id
      where vm.vehicle_id = v.id and m.chat_jid <> p_chat_jid
    )
  order by v.id = any(p_suggested_ids) desc, v.received_at desc, v.id;
$$;
revoke all on function public.interpretation_review_vehicle_candidates(text, uuid[]) from public, anon;
grant execute on function public.interpretation_review_vehicle_candidates(text, uuid[]) to authenticated;

create or replace function public.resolve_message_interpretation_review(p_review_id uuid, p_accept boolean, p_vehicle_id uuid default null)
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
    if not exists (
      select 1 from public.interpretation_review_vehicle_candidates(m.chat_jid) candidate
      where candidate.id = vehicle_id_value
    ) then raise exception 'vehicle_group_mismatch'; end if;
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
  if r.proposal ->> 'action' <> 'ready' and exists (select 1 from public.vehicles other where other.id is distinct from vehicle_id_value and ((plate_value is not null and other.plate = plate_value) or (vin_value is not null and other.vin = vin_value) or (suffix_value is not null and other.vin_suffix = suffix_value))) then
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

-- Automatic and reviewed confirmations both cancel the outbox item in their transaction.
create function public.record_cancelled_ready_notice() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  update public.vehicles set whatsapp_send_status = 'cancelled'
  where id = new.vehicle_id;
  return null;
end;
$$;
revoke all on function public.record_cancelled_ready_notice() from public, anon, authenticated;
create trigger record_cancelled_ready_notice
  after update of status on public.whatsapp_outbox for each row
  when (new.kind = 'ready_reply' and new.status = 'cancelled' and old.status <> 'cancelled')
  execute function public.record_cancelled_ready_notice();

-- Reconcile older notices whose vehicle still shows a pending or failed send.
update public.vehicles v set whatsapp_send_status = 'cancelled'
from public.whatsapp_outbox o
where o.vehicle_id = v.id and o.kind = 'ready_reply' and o.status = 'cancelled'
  and v.whatsapp_send_status in ('pending', 'failed')
  and o.idempotency_key = 'ready_reply:' || v.id::text;

create or replace function public.retry_outbox(p_outbox_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status outbox_status;
begin
  if auth.uid() is null then
    raise exception 'unauthorized';
  end if;

  select status into v_status from whatsapp_outbox where id = p_outbox_id for update;
  if not found then
    raise exception 'outbox_not_found';
  end if;
  if v_status <> 'failed' then
    raise exception 'outbox_not_retryable';
  end if;

  update whatsapp_outbox
  set status = 'pending',
      last_error = null,
      attempts = 0
  where id = p_outbox_id;

  insert into vehicle_events (vehicle_id, type, payload, actor_id)
  select vehicle_id, 'send_retry_requested', jsonb_build_object('outbox_id', p_outbox_id), auth.uid()
  from whatsapp_outbox
  where id = p_outbox_id and vehicle_id is not null;
end;
$$;
