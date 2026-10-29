-- Chassi (VIN) passa a identificar o veículo, além da placa. Veículos vindos de lista de
-- texto nascem sem foto; a foto, quando chega, completa o cadastro.

alter table public.vehicles
  add column vin text,
  add column vin_suffix text,
  add column model text,
  add column color text;

alter table public.vehicles
  add constraint vehicles_vin_format check (
    vin is null or vin ~ '^[A-HJ-NPR-Z0-9]{17}$'
  ),
  add constraint vehicles_vin_suffix_format check (
    vin_suffix is null or vin_suffix ~ '^[A-HJ-NPR-Z0-9]{8}$'
  );

create unique index vehicles_vin_key on public.vehicles (vin) where vin is not null;
create index vehicles_vin_suffix_idx on public.vehicles (vin_suffix);

-- O sufixo (últimos 8 caracteres) é sempre derivado do chassi completo.
create or replace function public.vehicles_sync_vin_suffix()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.vin is not null then
    new.vin_suffix := right(new.vin, 8);
  end if;
  return new;
end;
$$;

create trigger vehicles_vin_suffix
  before insert or update of vin, vin_suffix on public.vehicles
  for each row execute function public.vehicles_sync_vin_suffix();

-- Resposta "Pronto" só para veículo com foto individual. Veículo que entrou por lista
-- (sem foto) muda de status normalmente, mas não gera resposta no grupo.
create or replace function public.mark_vehicle_ready(p_vehicle_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status vehicle_status;
  v_msg_key text;
  v_photo_id uuid;
  v_out_id uuid;
begin
  if auth.uid() is null then
    raise exception 'unauthorized';
  end if;

  select status, original_message_key, photo_message_id
    into v_status, v_msg_key, v_photo_id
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
      whatsapp_send_status = case when v_photo_id is not null then 'pending' else null end
  where id = p_vehicle_id;

  insert into vehicle_events (vehicle_id, type, payload, actor_id)
  values (p_vehicle_id, 'status_changed', jsonb_build_object('to', 'ready'), auth.uid());

  if v_photo_id is null then
    return null;
  end if;

  insert into whatsapp_outbox (vehicle_id, kind, quoted_message_key, body, idempotency_key)
  values (
    p_vehicle_id,
    'ready_reply',
    v_msg_key,
    'Pronto',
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
  v_photo_id uuid;
begin
  if auth.uid() is null then
    raise exception 'unauthorized';
  end if;

  select status, original_message_key, photo_message_id
    into v_status, v_msg_key, v_photo_id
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
        when p_to = 'ready' and v_photo_id is not null then 'pending'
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

  if p_to = 'ready' and v_photo_id is not null then
    insert into whatsapp_outbox (vehicle_id, kind, quoted_message_key, body, idempotency_key)
    values (
      p_vehicle_id,
      'ready_reply',
      v_msg_key,
      'Pronto',
      'ready_reply:' || p_vehicle_id::text
    )
    on conflict (idempotency_key) do nothing;
  end if;
end;
$$;

-- Usada pelo worker quando uma foto identifica um veículo que já existe (ex.: vindo de lista).
-- A foto e os vínculos migram para o veículo de destino, e o veículo de origem é removido.
create or replace function public.merge_vehicle_into(p_source uuid, p_target uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_source = p_target then
    return;
  end if;

  if not exists (select 1 from vehicles where id = p_source)
     or not exists (select 1 from vehicles where id = p_target) then
    raise exception 'vehicle_not_found';
  end if;

  insert into vehicle_messages (vehicle_id, message_id, relation)
  select p_target, message_id, relation
  from vehicle_messages
  where vehicle_id = p_source
  on conflict (vehicle_id, message_id) do nothing;

  update vehicle_events set vehicle_id = p_target where vehicle_id = p_source;
  update whatsapp_outbox set vehicle_id = p_target where vehicle_id = p_source;

  update vehicles as t
  set photo_message_id = coalesce(t.photo_message_id, s.photo_message_id),
      photo_path = coalesce(t.photo_path, s.photo_path),
      original_message_key = coalesce(t.original_message_key, s.original_message_key),
      predicted_delivery_at = coalesce(t.predicted_delivery_at, s.predicted_delivery_at),
      employee_id = coalesce(t.employee_id, s.employee_id),
      employee_name = coalesce(t.employee_name, s.employee_name),
      notes = coalesce(t.notes, s.notes),
      ocr_confidence = coalesce(t.ocr_confidence, s.ocr_confidence),
      received_at = least(t.received_at, s.received_at)
  from vehicles as s
  where s.id = p_source and t.id = p_target;

  delete from vehicles where id = p_source;
end;
$$;

revoke all on function public.merge_vehicle_into(uuid, uuid) from public, anon, authenticated;
grant execute on function public.merge_vehicle_into(uuid, uuid) to service_role;

-- Correção manual do chassi pela tela do veículo (mesmo perfil de quem corrige a placa).
create or replace function public.update_vehicle_vin(p_vehicle_id uuid, p_vin text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_vin text := upper(regexp_replace(coalesce(p_vin, ''), '[^A-Za-z0-9]', '', 'g'));
  v_old text;
begin
  if auth.uid() is null then
    raise exception 'unauthorized';
  end if;

  if v_vin !~ '^[A-HJ-NPR-Z0-9]{17}$' then
    raise exception 'invalid_vin';
  end if;

  select vin into v_old from vehicles where id = p_vehicle_id for update;
  if not found then
    raise exception 'vehicle_not_found';
  end if;

  if exists (select 1 from vehicles where vin = v_vin and id <> p_vehicle_id) then
    raise exception 'vin_already_registered';
  end if;

  update vehicles set vin = v_vin where id = p_vehicle_id;

  insert into vehicle_events (vehicle_id, type, payload, actor_id)
  values (
    p_vehicle_id,
    'vin_corrected',
    jsonb_build_object('from', v_old, 'to', v_vin),
    auth.uid()
  );
end;
$$;

revoke all on function public.update_vehicle_vin(uuid, text) from public, anon;
grant execute on function public.update_vehicle_vin(uuid, text) to authenticated;

-- A visualização pública identifica veículo sem placa pelo sufixo do chassi (o mesmo
-- que aparece no adesivo do vidro). O chassi completo não é exposto.
drop function if exists public.list_public_vehicles();

create or replace function public.list_public_vehicles()
returns table (
  id uuid,
  plate text,
  vin_suffix text,
  status public.vehicle_status,
  photo_path text,
  received_at timestamptz,
  predicted_delivery_at timestamptz,
  completed_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    v.id,
    v.plate,
    v.vin_suffix,
    v.status,
    v.photo_path,
    v.received_at,
    v.predicted_delivery_at,
    v.completed_at
  from public.vehicles as v
  where v.status <> 'ready'
    or v.completed_at >= pg_catalog.now() - pg_catalog.interval '1 day'
  order by v.predicted_delivery_at asc nulls last, v.received_at asc
  limit 100;
$$;

revoke all on function public.list_public_vehicles() from public, anon, authenticated;
grant execute on function public.list_public_vehicles() to anon, authenticated;

notify pgrst, 'reload schema';
