create or replace function public.mark_vehicle_ready(p_vehicle_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status vehicle_status;
  v_msg_key text;
  v_can_reply boolean;
  v_identifier text;
  v_out_id uuid;
begin
  if auth.uid() is null then
    raise exception 'unauthorized';
  end if;

  select status, original_message_key,
    photo_path is not null and exists (select 1 from public.whatsapp_messages m where m.message_key = vehicles.original_message_key and m.message_id is not null),
    coalesce(vin_suffix, right(vin, 8), plate)
    into v_status, v_msg_key, v_can_reply, v_identifier
  from vehicles
  where id = p_vehicle_id
  for update;

  if not found then
    raise exception 'vehicle_not_found';
  end if;

  if v_status = 'ready' then
    select id into v_out_id from whatsapp_outbox
      where idempotency_key = 'ready_reply:' || p_vehicle_id::text;
    return v_out_id;
  end if;

  if v_status not in ('waiting', 'washing', 'processing_error') then
    raise exception 'invalid_transition';
  end if;

  update vehicles
  set status = 'ready',
      completed_at = now(),
      whatsapp_send_status = 'pending'
  where id = p_vehicle_id;

  insert into vehicle_events (vehicle_id, type, payload, actor_id)
  values (p_vehicle_id, 'status_changed', jsonb_build_object('to', 'ready'), auth.uid());

  if not v_can_reply and v_identifier is null then
    raise exception 'vehicle_identifier_required';
  end if;

  insert into whatsapp_outbox (vehicle_id, kind, quoted_message_key, body, idempotency_key)
  values (
    p_vehicle_id,
    'ready_reply',
    case when v_can_reply then v_msg_key else null end,
    case when v_can_reply then 'Pronto' else 'Pronto: ' || v_identifier end,
    'ready_reply:' || p_vehicle_id::text
  )
  on conflict (idempotency_key) do nothing
  returning id into v_out_id;

  if v_out_id is null then
    select id into v_out_id from whatsapp_outbox
      where idempotency_key = 'ready_reply:' || p_vehicle_id::text;
  end if;

  return v_out_id;
end;
$$;

create or replace function public.transition_vehicle(
  p_vehicle_id uuid,
  p_to vehicle_status,
  p_washing_started_at timestamptz default null,
  p_completed_at timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status vehicle_status;
  v_msg_key text;
  v_can_reply boolean;
  v_identifier text;
begin
  if auth.uid() is null then
    raise exception 'unauthorized';
  end if;

  select status, original_message_key,
    photo_path is not null and exists (select 1 from public.whatsapp_messages m where m.message_key = vehicles.original_message_key and m.message_id is not null),
    coalesce(vin_suffix, right(vin, 8), plate)
    into v_status, v_msg_key, v_can_reply, v_identifier
  from vehicles where id = p_vehicle_id for update;

  if not found then
    raise exception 'vehicle_not_found';
  end if;

  if v_status = p_to then
    return;
  end if;

  update vehicles
  set status = p_to,
      washing_started_at = case
        when p_to = 'washing' and p_washing_started_at is not null then p_washing_started_at
        when p_to = 'washing' and washing_started_at is null then now()
        else washing_started_at
      end,
      completed_at = case
        when p_to = 'ready' and p_completed_at is not null then p_completed_at
        when p_to = 'ready' and completed_at is null then now()
        else completed_at
      end,
      whatsapp_send_status = case
        when p_to = 'ready' then 'pending'
        else whatsapp_send_status
      end
  where id = p_vehicle_id;

  insert into vehicle_events (vehicle_id, type, payload, actor_id)
  values (
    p_vehicle_id,
    'status_changed',
    jsonb_build_object('from', v_status, 'to', p_to),
    auth.uid()
  );

  if p_to = 'ready' then
    if not v_can_reply and v_identifier is null then
      raise exception 'vehicle_identifier_required';
    end if;
    insert into whatsapp_outbox (vehicle_id, kind, quoted_message_key, body, idempotency_key)
    values (
      p_vehicle_id,
      'ready_reply',
      case when v_can_reply then v_msg_key else null end,
      case when v_can_reply then 'Pronto' else 'Pronto: ' || v_identifier end,
      'ready_reply:' || p_vehicle_id::text
    )
    on conflict (idempotency_key) do nothing;
  end if;
end;
$$;

