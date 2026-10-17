alter table profiles enable row level security;
alter table employees enable row level security;
alter table business_settings enable row level security;
alter table whatsapp_messages enable row level security;
alter table vehicles enable row level security;
alter table vehicle_messages enable row level security;
alter table vehicle_events enable row level security;
alter table whatsapp_outbox enable row level security;
alter table processing_jobs enable row level security;
alter table whatsapp_connection_state enable row level security;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

create or replace function public.is_authenticated()
returns boolean
language sql
stable
as $$
  select auth.uid() is not null;
$$;

create or replace function public.protect_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role
     and current_user in ('authenticated', 'anon')
     and not public.is_admin() then
    raise exception 'forbidden';
  end if;
  return new;
end;
$$;

create trigger profiles_protect_role before update on profiles
  for each row execute function public.protect_profile_role();

create policy profiles_select on profiles
  for select to authenticated
  using (id = auth.uid() or public.is_admin());

create policy profiles_update_own on profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

create policy profiles_update_admin on profiles
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy employees_select on employees
  for select to authenticated using (true);
create policy employees_insert on employees
  for insert to authenticated with check (public.is_admin());
create policy employees_update on employees
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy employees_delete on employees
  for delete to authenticated using (public.is_admin());

create policy business_settings_select on business_settings
  for select to authenticated using (true);
create policy business_settings_update on business_settings
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy whatsapp_messages_select on whatsapp_messages
  for select to authenticated using (true);
create policy whatsapp_messages_insert on whatsapp_messages
  for insert to authenticated with check (true);
create policy whatsapp_messages_update on whatsapp_messages
  for update to authenticated using (true) with check (true);

create policy vehicles_select on vehicles
  for select to authenticated using (true);
create policy vehicles_insert on vehicles
  for insert to authenticated with check (true);
create policy vehicles_update on vehicles
  for update to authenticated using (true) with check (true);

create policy vehicle_messages_select on vehicle_messages
  for select to authenticated using (true);
create policy vehicle_messages_insert on vehicle_messages
  for insert to authenticated with check (true);
create policy vehicle_messages_delete on vehicle_messages
  for delete to authenticated using (true);

create policy vehicle_events_select on vehicle_events
  for select to authenticated using (true);
create policy vehicle_events_insert on vehicle_events
  for insert to authenticated with check (true);

create policy whatsapp_outbox_select on whatsapp_outbox
  for select to authenticated using (true);

create policy processing_jobs_select on processing_jobs
  for select to authenticated using (public.is_admin());
create policy processing_jobs_insert on processing_jobs
  for insert to authenticated with check (public.is_admin());

create policy whatsapp_connection_state_select on whatsapp_connection_state
  for select to authenticated using (true);

create or replace function public.mark_vehicle_ready(p_vehicle_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status vehicle_status;
  v_historical boolean;
  v_msg_key text;
  v_out_id uuid;
begin
  if auth.uid() is null then
    raise exception 'unauthorized';
  end if;

  select status, historical, original_message_key
    into v_status, v_historical, v_msg_key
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
      completed_at = case when historical then completed_at else now() end,
      whatsapp_send_status = case when historical then 'not_needed' else 'pending' end
  where id = p_vehicle_id;

  insert into vehicle_events (vehicle_id, type, payload, actor_id)
  values (p_vehicle_id, 'status_changed', jsonb_build_object('to', 'ready'), auth.uid());

  if not v_historical then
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
  v_historical boolean;
  v_msg_key text;
begin
  if auth.uid() is null then
    raise exception 'unauthorized';
  end if;

  select status, historical, original_message_key
    into v_status, v_historical, v_msg_key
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
        when p_to = 'ready' and not v_historical and p_completed_at is not null then p_completed_at
        when p_to = 'ready' and not v_historical and completed_at is null then now()
        when p_to = 'ready' and v_historical then completed_at
        else completed_at
      end,
      whatsapp_send_status = case
        when p_to = 'ready' and v_historical then 'not_needed'
        when p_to = 'ready' and not v_historical then 'pending'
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

  if p_to = 'ready' and not v_historical then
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

create or replace function public.update_vehicle_plate(
  p_vehicle_id uuid,
  p_plate text,
  p_plate_status plate_status default 'confirmed'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old text;
begin
  if auth.uid() is null then
    raise exception 'unauthorized';
  end if;

  select plate into v_old from vehicles where id = p_vehicle_id for update;
  if not found then
    raise exception 'vehicle_not_found';
  end if;

  update vehicles
  set plate = upper(regexp_replace(p_plate, '[^A-Za-z0-9]', '', 'g')),
      plate_status = p_plate_status,
      needs_review = case when p_plate_status = 'confirmed' then false else needs_review end
  where id = p_vehicle_id;

  insert into vehicle_events (vehicle_id, type, payload, actor_id)
  values (
    p_vehicle_id,
    'plate_corrected',
    jsonb_build_object('from', v_old, 'to', p_plate),
    auth.uid()
  );
end;
$$;

create or replace function public.claim_next_job()
returns setof processing_jobs
language sql
security definer
set search_path = public
as $$
  update processing_jobs
  set status = 'processing',
      locked_at = now(),
      attempts = attempts + 1,
      updated_at = now()
  where id = (
    select id from processing_jobs
    where (status = 'pending')
       or (status = 'processing' and locked_at < now() - interval '5 minutes')
    order by created_at
    limit 1
    for update skip locked
  )
  returning *;
$$;

create or replace function public.claim_next_outbox(
  p_stale_before timestamptz default null,
  p_limit int default 10
)
returns setof whatsapp_outbox
language sql
security definer
set search_path = public
as $$
  update whatsapp_outbox
  set status = 'sending',
      attempts = attempts + 1,
      updated_at = now()
  where id in (
    select id from whatsapp_outbox
    where status = 'pending'
       or (status = 'sending' and updated_at < coalesce(p_stale_before, now() - interval '2 minutes'))
    order by requested_at
    limit greatest(p_limit, 1)
    for update skip locked
  )
  returning *;
$$;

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
  if v_status not in ('failed', 'cancelled') then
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

revoke execute on function public.mark_vehicle_ready(uuid) from public, anon;
revoke execute on function public.transition_vehicle(uuid, vehicle_status, timestamptz, timestamptz) from public, anon;
revoke execute on function public.update_vehicle_plate(uuid, text, plate_status) from public, anon;
revoke execute on function public.retry_outbox(uuid) from public, anon;
revoke execute on function public.claim_next_job() from public, anon, authenticated;
revoke execute on function public.claim_next_outbox(timestamptz, int) from public, anon, authenticated;
revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.is_authenticated() from public, anon;

grant execute on function public.is_admin() to authenticated, service_role;
grant execute on function public.is_authenticated() to authenticated, service_role;
grant execute on function public.mark_vehicle_ready(uuid) to authenticated;
grant execute on function public.transition_vehicle(uuid, vehicle_status, timestamptz, timestamptz) to authenticated;
grant execute on function public.update_vehicle_plate(uuid, text, plate_status) to authenticated;
grant execute on function public.retry_outbox(uuid) to authenticated;
grant execute on function public.claim_next_job() to service_role;
grant execute on function public.claim_next_outbox(timestamptz, int) to service_role;
