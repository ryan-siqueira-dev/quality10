-- Wash entries may share a vehicle identification; the entry itself is distinct.
alter table public.vehicles drop constraint vehicles_vin_suffix_format;
alter table public.vehicles add constraint vehicles_vin_suffix_format check (vin_suffix is null or vin_suffix ~ '^[A-HJ-NPR-Z0-9]{4,8}$');
drop index public.vehicles_vin_key;
create index vehicles_vin_idx on public.vehicles (vin) where vin is not null;

create or replace function public.finish_message_interpretation_job(p_job_id uuid, p_attempt integer, p_result jsonb)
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
    -- A new arrival creates a new wash entry, even if another entry shares its identifier.
    -- Invalid identifiers still require human review; uncertainty alone does not lose the car.
    if item ->> 'action' = 'upsert' and review_reason is distinct from 'identificação inválida' then
      insert into public.vehicles (plate, plate_raw, plate_status, vin, vin_suffix, model, color, notes, received_at, predicted_delivery_at, photo_message_id, photo_path, original_message_key, needs_review)
      values (plate_value, plate_value, case when plate_value is null then 'unknown'::plate_status else 'ocr'::plate_status end, vin_value, suffix_value, nullif(item ->> 'model', ''), nullif(item ->> 'color', ''), nullif(item ->> 'notes', ''), m.message_ts, delivery_value, case when m.kind = 'image' then m.id end, case when m.kind = 'image' then m.media_path end, m.message_key,
        review_reason is not null or delivery_value is null or (plate_value is null and vin_value is null and (suffix_value is null or length(suffix_value) < 8))) returning id into candidate_id;
      insert into public.vehicle_messages(vehicle_id, message_id, relation) values (candidate_id, m.id, 'related') on conflict do nothing;
      insert into public.vehicle_events(vehicle_id, type, payload) values (candidate_id, 'interpretation_applied', jsonb_build_object('job_id', p_job_id, 'action', 'upsert'));
      idx := idx + 1;
      continue;
    end if;
    select count(*), (array_agg(found.id))[1] into candidate_count, candidate_id from (
      select distinct vehicles.id from public.vehicles vehicles
      left join public.vehicle_messages vm on vm.vehicle_id = vehicles.id
      left join public.whatsapp_messages quoted on quoted.id = vm.message_id
      where (item ->> 'action' <> 'ready' or vehicles.status <> 'ready') and ((plate_value is not null and vehicles.plate = plate_value)
         or (vin_value is not null and vehicles.vin = vin_value)
         or (suffix_value is not null and vehicles.vin_suffix is not null and right(vehicles.vin_suffix, least(length(vehicles.vin_suffix), length(suffix_value))) = right(suffix_value, least(length(vehicles.vin_suffix), length(suffix_value))))
         or (m.kind = 'image' and vehicles.photo_message_id = m.id)
         or (m.quoted_message_key is not null and (vehicles.original_message_key = m.quoted_message_key or quoted.message_key = m.quoted_message_key)))
    ) found;
    -- A direct reply identifies a specific entry even when identifiers are reused.
    if item ->> 'action' = 'ready' and m.quoted_message_key is not null then
      select count(*), (array_agg(quoted_candidate.id))[1] into candidate_count, candidate_id from (
        select distinct vehicles.id from public.vehicles vehicles
        left join public.vehicle_messages vm on vm.vehicle_id = vehicles.id
        left join public.whatsapp_messages quoted on quoted.id = vm.message_id
        where vehicles.original_message_key = m.quoted_message_key or quoted.message_key = m.quoted_message_key
      ) quoted_candidate;
      if candidate_count = 0 then
        select count(*), (array_agg(found.id))[1] into candidate_count, candidate_id from (
          select distinct vehicles.id from public.vehicles vehicles
          where vehicles.status <> 'ready' and ((plate_value is not null and vehicles.plate = plate_value)
             or (vin_value is not null and vehicles.vin = vin_value)
             or (suffix_value is not null and vehicles.vin_suffix is not null and right(vehicles.vin_suffix, least(length(vehicles.vin_suffix), length(suffix_value))) = right(suffix_value, least(length(vehicles.vin_suffix), length(suffix_value)))))
        ) found;
      end if;
    end if;
    if candidate_count > 1 then review_reason := 'mais de um veículo corresponde'; end if;
    if candidate_count = 1 then
      select * into v from public.vehicles where id = candidate_id for update;
      if (plate_value is not null and v.plate is not null and plate_value <> v.plate)
        or (vin_value is not null and v.vin is not null and vin_value <> v.vin)
        or (suffix_value is not null and v.vin_suffix is not null and right(v.vin_suffix, least(length(v.vin_suffix), length(suffix_value))) <> right(suffix_value, least(length(v.vin_suffix), length(suffix_value))))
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


-- Os operadores não têm INSERT direto; a criação e sua auditoria são atômicas.
create or replace function public.create_manual_vehicle(
  p_plate text, p_vin text, p_employee_id uuid, p_employee_name text,
  p_predicted_delivery_at timestamptz, p_notes text
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_plate text := nullif(upper(regexp_replace(coalesce(p_plate, ''), '[^A-Za-z0-9]', '', 'g')), '');
  v_vin text := nullif(upper(regexp_replace(coalesce(p_vin, ''), '[^A-Za-z0-9]', '', 'g')), '');
  v_employee_name text;
  v_id uuid;
  v_sum integer := 0;
  v_char text;
  v_value integer;
  v_weights integer[] := array[8,7,6,5,4,3,2,10,0,9,8,7,6,5,4,3,2];
begin
  if auth.uid() is null then raise exception 'unauthorized'; end if;
  if v_plate is null and v_vin is null then raise exception 'identifier_required'; end if;
  if v_plate is not null and v_plate !~ '^([A-Z]{3}[0-9][A-Z][0-9]{2}|[A-Z]{3}[0-9]{4}|[A-Z]{2}[0-9]{6})$' then
    raise exception 'invalid_plate';
  end if;
  if v_vin is not null and v_vin !~ '^[A-HJ-NPR-Z0-9]{17}$' then raise exception 'invalid_vin'; end if;
  if v_vin is not null then
    for i in 1..17 loop
      v_char := substr(v_vin, i, 1);
      if v_char ~ '^[0-9]$' then
        v_value := v_char::integer;
      else
        v_value := substr('12345678123457923456789', strpos('ABCDEFGHJKLMNPRSTUVWXYZ', v_char), 1)::integer;
      end if;
      v_sum := v_sum + v_value * v_weights[i];
    end loop;
    if substr(v_vin, 9, 1) <> (case when v_sum % 11 = 10 then 'X' else (v_sum % 11)::text end) then
      raise exception 'invalid_vin';
    end if;
  end if;
  if length(btrim(p_notes)) > 2000 then raise exception 'notes_too_long'; end if;
  if p_employee_id is not null then
    select name into v_employee_name from public.employees where id = p_employee_id and active;
    if not found then raise exception 'employee_not_available'; end if;
  else
    v_employee_name := nullif(btrim(p_employee_name), '');
    if length(v_employee_name) > 80 then raise exception 'employee_name_too_long'; end if;
  end if;
  lock table public.vehicles in share row exclusive mode;
  if v_vin is not null and exists (select 1 from public.vehicles where vin = v_vin) then raise exception 'vin_already_registered'; end if;
  begin
    insert into public.vehicles (plate, plate_raw, plate_status, vin, employee_id, employee_name, received_at, predicted_delivery_at, notes)
    values (v_plate, v_plate, case when v_plate is null then 'unknown'::plate_status else 'confirmed'::plate_status end,
      v_vin, p_employee_id, v_employee_name, now(), p_predicted_delivery_at, nullif(btrim(p_notes), ''))
    returning id into v_id;
  exception when unique_violation then
    if v_vin is not null and exists (select 1 from public.vehicles where vin = v_vin) then
      raise exception 'vin_already_registered';
    end if;
    raise;
  end;
  insert into public.vehicle_events (vehicle_id, type, payload, actor_id)
  values (v_id, 'created_manual', '{}'::jsonb, auth.uid());
  return v_id;
end;
$$;
revoke all on function public.create_manual_vehicle(text, text, uuid, text, timestamptz, text) from public, anon;
grant execute on function public.create_manual_vehicle(text, text, uuid, text, timestamptz, text) to authenticated;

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

