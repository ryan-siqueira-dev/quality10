-- Keep completion matching within the source group; unknown manual entries remain eligible.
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
        and not exists (select 1 from public.vehicle_messages scoped_vm join public.whatsapp_messages scoped_m on scoped_m.id = scoped_vm.message_id where scoped_vm.vehicle_id = vehicles.id and scoped_m.chat_jid <> m.chat_jid)
        and not exists (select 1 from public.whatsapp_messages origin_m where origin_m.message_key = vehicles.original_message_key and origin_m.chat_jid <> m.chat_jid)
    ) found;
    -- A direct reply identifies a specific entry even when identifiers are reused.
    if item ->> 'action' = 'ready' and m.quoted_message_key is not null then
      select count(*), (array_agg(quoted_candidate.id))[1] into candidate_count, candidate_id from (
        select distinct vehicles.id from public.vehicles vehicles
        left join public.vehicle_messages vm on vm.vehicle_id = vehicles.id
        left join public.whatsapp_messages quoted on quoted.id = vm.message_id
        where (vehicles.original_message_key = m.quoted_message_key or quoted.message_key = m.quoted_message_key)
          and exists (select 1 from public.whatsapp_messages quote_m where quote_m.message_key = m.quoted_message_key and quote_m.chat_jid = m.chat_jid)
        and not exists (select 1 from public.vehicle_messages scoped_vm join public.whatsapp_messages scoped_m on scoped_m.id = scoped_vm.message_id where scoped_vm.vehicle_id = vehicles.id and scoped_m.chat_jid <> m.chat_jid)
        and not exists (select 1 from public.whatsapp_messages origin_m where origin_m.message_key = vehicles.original_message_key and origin_m.chat_jid <> m.chat_jid)
      ) quoted_candidate;
      if candidate_count = 0 then
        select count(*), (array_agg(found.id))[1] into candidate_count, candidate_id from (
          select distinct vehicles.id from public.vehicles vehicles
          where vehicles.status <> 'ready' and ((plate_value is not null and vehicles.plate = plate_value)
             or (vin_value is not null and vehicles.vin = vin_value)
             or (suffix_value is not null and vehicles.vin_suffix is not null and right(vehicles.vin_suffix, least(length(vehicles.vin_suffix), length(suffix_value))) = right(suffix_value, least(length(vehicles.vin_suffix), length(suffix_value)))))
        and not exists (select 1 from public.vehicle_messages scoped_vm join public.whatsapp_messages scoped_m on scoped_m.id = scoped_vm.message_id where scoped_vm.vehicle_id = vehicles.id and scoped_m.chat_jid <> m.chat_jid)
        and not exists (select 1 from public.whatsapp_messages origin_m where origin_m.message_key = vehicles.original_message_key and origin_m.chat_jid <> m.chat_jid)
        ) found;
      end if;
    end if;
    -- A photo can report a completed service without an earlier arrival message.
    -- The explicit completion establishes status independently of model uncertainty.
    if candidate_count = 0 and item ->> 'action' = 'ready'
      and m.kind = 'image' and m.media_path is not null
      and lower(btrim(m.body)) ~ '^(teste? +drive +(pronto|feito)|pront[oa])([[:space:]!.✅✔️])*$'
      and review_reason is distinct from 'identificação inválida' then
      insert into public.vehicles (
        plate, plate_raw, plate_status, vin, vin_suffix, model, color, notes,
        received_at, completed_at, status, predicted_delivery_at,
        photo_message_id, photo_path, original_message_key, needs_review
      ) values (
        plate_value, plate_value,
        case when plate_value is null then 'unknown'::plate_status else 'ocr'::plate_status end,
        vin_value, suffix_value, nullif(item ->> 'model', ''), nullif(item ->> 'color', ''),
        coalesce(nullif(item ->> 'notes', ''), m.body),
        m.message_ts, m.message_ts, 'ready', delivery_value,
        m.id, m.media_path, m.message_key,
        plate_value is null and vin_value is null and (suffix_value is null or length(suffix_value) < 8)
      ) returning id into candidate_id;
      insert into public.vehicle_messages(vehicle_id, message_id, relation) values(candidate_id, m.id, 'confirmation');
      insert into public.vehicle_events(vehicle_id, type, payload) values(
        candidate_id, 'interpretation_applied', jsonb_build_object('job_id', p_job_id, 'action', 'ready', 'source', 'whatsapp', 'arrival_missing', true));
      idx := idx + 1;
      continue;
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
