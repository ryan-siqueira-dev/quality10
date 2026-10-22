-- A visualização pública mostra a foto do carro ao lado da placa para o cliente
-- reconhecer o veículo. O bucket continua privado: o acesso anônimo ao Storage é
-- limitado por RLS às fotos dos veículos atualmente exibidos no quadro público.
drop function if exists public.list_public_vehicles();

create or replace function public.list_public_vehicles()
returns table (
  id uuid,
  plate text,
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

-- Mesma janela de visibilidade da RPC acima: operação ou concluído nas últimas 24h.
-- SECURITY DEFINER porque o papel anon não tem leitura direta em public.vehicles.
create or replace function public.is_public_vehicle_photo(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.vehicles as v
    where v.photo_path = p_object_name
      and (
        v.status <> 'ready'
        or v.completed_at >= pg_catalog.now() - pg_catalog.interval '1 day'
      )
  );
$$;

revoke all on function public.is_public_vehicle_photo(text) from public;
grant execute on function public.is_public_vehicle_photo(text) to anon, authenticated;

grant usage on schema storage to anon;
grant select on storage.objects to anon;

create policy "vehicle photos public read" on storage.objects
  for select to anon
  using (
    bucket_id = 'vehicle-photos'
    and public.is_public_vehicle_photo(name)
  );

notify pgrst, 'reload schema';
