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
  where v.received_at >= ((pg_catalog.now() at time zone 'America/Sao_Paulo')::date::timestamp at time zone 'America/Sao_Paulo')
    and v.received_at < (((pg_catalog.now() at time zone 'America/Sao_Paulo')::date + 1)::timestamp at time zone 'America/Sao_Paulo')
  order by v.predicted_delivery_at asc nulls last, v.received_at asc
  limit 100;
$$;

revoke all on function public.list_public_vehicles() from public, anon, authenticated;
grant execute on function public.list_public_vehicles() to anon, authenticated;

create or replace function public.is_public_vehicle_photo(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.vehicles as v
    where v.photo_path = p_object_name
      and v.received_at >= ((pg_catalog.now() at time zone 'America/Sao_Paulo')::date::timestamp at time zone 'America/Sao_Paulo')
    and v.received_at < (((pg_catalog.now() at time zone 'America/Sao_Paulo')::date + 1)::timestamp at time zone 'America/Sao_Paulo')
  );
$$;

notify pgrst, 'reload schema';
