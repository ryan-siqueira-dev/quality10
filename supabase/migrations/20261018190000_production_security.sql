-- Authenticated users must not bypass the SECURITY DEFINER RPCs or the worker's
-- service-role writes by mutating operational tables through the Data API.
drop policy if exists whatsapp_messages_insert on public.whatsapp_messages;
drop policy if exists whatsapp_messages_update on public.whatsapp_messages;
drop policy if exists vehicles_insert on public.vehicles;
drop policy if exists vehicles_update on public.vehicles;
drop policy if exists vehicle_messages_insert on public.vehicle_messages;
drop policy if exists vehicle_messages_delete on public.vehicle_messages;
drop policy if exists vehicle_events_insert on public.vehicle_events;
drop policy if exists processing_jobs_insert on public.processing_jobs;

revoke all privileges on table
  public.whatsapp_messages,
  public.vehicles,
  public.vehicle_messages,
  public.vehicle_events,
  public.whatsapp_outbox,
  public.processing_jobs,
  public.whatsapp_connection_state
from public, anon;

revoke all privileges on table
  public.whatsapp_messages,
  public.vehicles,
  public.vehicle_messages,
  public.vehicle_events,
  public.whatsapp_outbox,
  public.processing_jobs,
  public.whatsapp_connection_state
from authenticated;

grant select on table
  public.whatsapp_messages,
  public.vehicles,
  public.vehicle_messages,
  public.vehicle_events,
  public.whatsapp_outbox,
  public.processing_jobs,
  public.whatsapp_connection_state
to authenticated;

grant all privileges on table
  public.whatsapp_messages,
  public.vehicles,
  public.vehicle_messages,
  public.vehicle_events,
  public.whatsapp_outbox,
  public.processing_jobs,
  public.whatsapp_connection_state
to service_role;

-- SECURITY DEFINER changes current_user to the function owner. Use auth.uid()
-- to distinguish an authenticated request from a trusted SQL bootstrap action.
create or replace function public.protect_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role
     and auth.uid() is not null
     and not public.is_admin() then
    raise exception 'forbidden';
  end if;
  return new;
end;
$$;

create or replace function public.update_vehicle_details(
  p_vehicle_id uuid,
  p_employee_id uuid,
  p_employee_name text,
  p_predicted_delivery_at timestamptz,
  p_notes text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_employee_name text;
begin
  if auth.uid() is null then
    raise exception 'unauthorized';
  end if;

  if p_notes is not null and char_length(btrim(p_notes)) > 2000 then
    raise exception 'notes_too_long';
  end if;

  if p_employee_id is not null then
    select name into v_employee_name
    from public.employees
    where id = p_employee_id and active;

    if not found then
      raise exception 'employee_not_available';
    end if;
  else
    v_employee_name := nullif(btrim(p_employee_name), '');
    if v_employee_name is not null and char_length(v_employee_name) > 80 then
      raise exception 'employee_name_too_long';
    end if;
  end if;

  update public.vehicles
  set employee_id = p_employee_id,
      employee_name = v_employee_name,
      predicted_delivery_at = p_predicted_delivery_at,
      notes = nullif(btrim(p_notes), '')
  where id = p_vehicle_id;

  if not found then
    raise exception 'vehicle_not_found';
  end if;
end;
$$;

revoke all on function public.update_vehicle_details(uuid, uuid, text, timestamptz, text)
  from public, anon;
grant execute on function public.update_vehicle_details(uuid, uuid, text, timestamptz, text)
  to authenticated;

notify pgrst, 'reload schema';
