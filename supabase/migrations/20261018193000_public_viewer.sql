revoke all privileges on table
  public.profiles,
  public.employees,
  public.business_settings,
  public.whatsapp_messages,
  public.vehicles,
  public.vehicle_messages,
  public.vehicle_events,
  public.whatsapp_outbox,
  public.processing_jobs,
  public.whatsapp_connection_state
from public, anon;

create or replace function public.list_public_vehicles()
returns table (
  id uuid,
  plate text,
  status public.vehicle_status,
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
