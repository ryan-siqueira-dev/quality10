-- Os operadores não têm INSERT direto; a criação e sua auditoria são atômicas.
create function public.create_manual_vehicle(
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
