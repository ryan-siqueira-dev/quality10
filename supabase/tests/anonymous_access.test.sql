begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(12);

select ok(
  to_regprocedure('public.list_public_vehicles()') is null,
  'the public vehicle read RPC has been removed'
);
select ok(
  to_regprocedure('public.is_public_vehicle_photo(text)') is null,
  'the public vehicle photo function has been removed'
);

select ok(
  not has_table_privilege('anon', 'public.profiles', 'SELECT')
    and not has_table_privilege('anon', 'public.employees', 'SELECT')
    and not has_table_privilege('anon', 'public.business_settings', 'SELECT')
    and not has_table_privilege('anon', 'public.whatsapp_messages', 'SELECT')
    and not has_table_privilege('anon', 'public.vehicles', 'SELECT')
    and not has_table_privilege('anon', 'public.vehicle_messages', 'SELECT')
    and not has_table_privilege('anon', 'public.vehicle_events', 'SELECT')
    and not has_table_privilege('anon', 'public.whatsapp_outbox', 'SELECT')
    and not has_table_privilege('anon', 'public.processing_jobs', 'SELECT')
    and not has_table_privilege('anon', 'public.whatsapp_connection_state', 'SELECT'),
  'anonymous visitors cannot query base tables directly'
);
select ok(
  not has_table_privilege('anon', 'public.vehicles', 'INSERT')
    and not has_table_privilege('anon', 'public.vehicles', 'UPDATE')
    and not has_table_privilege('anon', 'public.vehicles', 'DELETE'),
  'anonymous visitors cannot mutate vehicles directly'
);
select ok(
  not has_function_privilege('anon', 'public.mark_vehicle_ready(uuid)', 'EXECUTE'),
  'anonymous visitors cannot mark a vehicle ready'
);
select ok(
  not has_function_privilege(
    'anon',
    'public.transition_vehicle(uuid, public.vehicle_status, timestamptz, timestamptz)',
    'EXECUTE'
  ),
  'anonymous visitors cannot change vehicle status'
);
select ok(
  not has_function_privilege('anon', 'public.update_vehicle_plate(uuid,text,public.plate_status)', 'EXECUTE'),
  'anonymous visitors cannot change vehicle plates'
);
select ok(
  not has_function_privilege('anon', 'public.retry_outbox(uuid)', 'EXECUTE'),
  'anonymous visitors cannot retry WhatsApp messages'
);
select ok(
  not has_function_privilege('anon', 'public.delete_vehicle(uuid)', 'EXECUTE'),
  'anonymous visitors cannot delete vehicles'
);

insert into storage.objects (bucket_id, name)
values ('vehicle-photos', 'private-photo.jpg');

select ok(
  not (select buckets.public from storage.buckets where buckets.id = 'vehicle-photos'),
  'the vehicle photo bucket stays private'
);

set local role anon;
select is(
  (select count(*) from storage.objects where bucket_id = 'vehicle-photos'),
  0::bigint,
  'anonymous visitors cannot read vehicle photos'
);
reset role;

set local role authenticated;
select is(
  (select count(*) from storage.objects where bucket_id = 'vehicle-photos' and name = 'private-photo.jpg'),
  1::bigint,
  'authenticated users can still read vehicle photos'
);
reset role;

select * from finish();
rollback;
