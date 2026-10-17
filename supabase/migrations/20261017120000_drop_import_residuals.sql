alter table vehicles drop constraint if exists vehicles_ready_requires_completed;
alter table vehicles drop column if exists historical;
alter table vehicles drop column if exists source;
alter table whatsapp_messages drop column if exists source;
drop type if exists message_source;

update vehicles
set completed_at = coalesce(completed_at, received_at, now())
where status = 'ready' and completed_at is null;

alter table vehicles add constraint vehicles_ready_requires_completed
  check (status <> 'ready' or completed_at is not null);

create or replace function public.mark_vehicle_ready(p_vehicle_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status vehicle_status;
  v_msg_key text;
  v_out_id uuid;
begin
  if auth.uid() is null then
    raise exception 'unauthorized';
  end if;

  select status, original_message_key
    into v_status, v_msg_key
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

  insert into whatsapp_outbox (vehicle_id, kind, quoted_message_key, body, idempotency_key)
  values (
    p_vehicle_id,
    'ready_reply',
    v_msg_key,
    'Pronto ✅',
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
begin
  if auth.uid() is null then
    raise exception 'unauthorized';
  end if;

  select status, original_message_key
    into v_status, v_msg_key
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
    insert into whatsapp_outbox (vehicle_id, kind, quoted_message_key, body, idempotency_key)
    values (
      p_vehicle_id,
      'ready_reply',
      v_msg_key,
      'Pronto ✅',
      'ready_reply:' || p_vehicle_id::text
    )
    on conflict (idempotency_key) do nothing;
  end if;
end;
$$;
