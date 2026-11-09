-- Preserve the entire explicitly reported chassis code, including nonstandard
-- codes of 9–16 characters. A standard full VIN still has exactly 17.
alter table public.vehicles drop constraint vehicles_vin_format;
alter table public.vehicles add constraint vehicles_vin_format check (
  vin is null or vin ~ '^[A-HJ-NPR-Z0-9]{9,17}$'
);
comment on column public.vehicles.vin is 'Chassi informado integral (9–16 caracteres) ou VIN completo (17 caracteres).';

-- Change only the length validator in the current RPC definitions. This keeps
-- group scoping, locking, completion behavior and existing authorization intact,
-- including deployments that already contain newer operational fixes.
do $migration$
declare
  target regprocedure;
  definition text;
  old_validation constant text := $pattern$!~ '^[A-HJ-NPR-Z0-9]{17}$'$pattern$;
  new_validation constant text := $pattern$!~ '^[A-HJ-NPR-Z0-9]{9,17}$'$pattern$;
begin
  foreach target in array array[
    'public.finish_message_interpretation_job(uuid,integer,jsonb)'::regprocedure,
    'public.resolve_message_interpretation_review(uuid,boolean,uuid)'::regprocedure,
    'public.update_vehicle_vin(uuid,text)'::regprocedure
  ] loop
    definition := pg_get_functiondef(target);
    if position(old_validation in definition) = 0 then
      raise exception 'unexpected_chassis_validator: %', target;
    end if;
    execute replace(definition, old_validation, new_validation);
  end loop;
end;
$migration$;

notify pgrst, 'reload schema';
