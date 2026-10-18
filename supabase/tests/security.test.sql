begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(17);

select ok(
  to_regprocedure('public.update_vehicle_details(uuid,uuid,text,timestamptz,text)') is not null,
  'the restricted vehicle-details RPC exists'
);
select ok(
  has_function_privilege(
    'authenticated',
    'public.update_vehicle_details(uuid,uuid,text,timestamptz,text)',
    'EXECUTE'
  ),
  'authenticated users can call the vehicle-details RPC'
);
select ok(
  not has_function_privilege(
    'anon',
    'public.update_vehicle_details(uuid,uuid,text,timestamptz,text)',
    'EXECUTE'
  ),
  'anonymous users cannot call the vehicle-details RPC'
);
select ok(
  has_table_privilege('authenticated', 'public.vehicles', 'SELECT'),
  'authenticated users retain read access to vehicles'
);
select ok(
  not has_table_privilege('authenticated', 'public.vehicles', 'INSERT')
    and not has_table_privilege('authenticated', 'public.vehicles', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.vehicles', 'DELETE'),
  'authenticated users cannot mutate vehicles directly'
);
select ok(
  not has_table_privilege('authenticated', 'public.whatsapp_messages', 'INSERT')
    and not has_table_privilege('authenticated', 'public.whatsapp_messages', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.whatsapp_messages', 'DELETE'),
  'authenticated users cannot mutate WhatsApp messages directly'
);
select ok(
  not has_table_privilege('authenticated', 'public.vehicle_messages', 'INSERT')
    and not has_table_privilege('authenticated', 'public.vehicle_messages', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.vehicle_messages', 'DELETE'),
  'authenticated users cannot mutate vehicle-message links directly'
);
select ok(
  not has_table_privilege('authenticated', 'public.vehicle_events', 'INSERT')
    and not has_table_privilege('authenticated', 'public.vehicle_events', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.vehicle_events', 'DELETE'),
  'authenticated users cannot forge or alter vehicle events directly'
);
select ok(
  not has_table_privilege('authenticated', 'public.whatsapp_outbox', 'INSERT')
    and not has_table_privilege('authenticated', 'public.whatsapp_outbox', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.whatsapp_outbox', 'DELETE'),
  'authenticated users cannot mutate the outbox directly'
);
select ok(
  not has_table_privilege('authenticated', 'public.processing_jobs', 'INSERT')
    and not has_table_privilege('authenticated', 'public.processing_jobs', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.processing_jobs', 'DELETE'),
  'authenticated users cannot mutate processing jobs directly'
);
select ok(
  not has_table_privilege('authenticated', 'public.whatsapp_connection_state', 'INSERT')
    and not has_table_privilege('authenticated', 'public.whatsapp_connection_state', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.whatsapp_connection_state', 'DELETE'),
  'authenticated users cannot mutate worker connection state directly'
);
select ok(
  has_table_privilege('service_role', 'public.vehicles', 'INSERT')
    and has_table_privilege('service_role', 'public.vehicles', 'UPDATE')
    and has_table_privilege('service_role', 'public.whatsapp_messages', 'INSERT'),
  'the worker service role retains its ingest and update permissions'
);

create table public._test_profile_role_guard (role public.user_role not null);
insert into public._test_profile_role_guard (role) values ('operator');
create trigger _test_protect_profile_role
  before update on public._test_profile_role_guard
  for each row execute function public.protect_profile_role();
grant select, update on public._test_profile_role_guard to authenticated;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok(
  $$update public._test_profile_role_guard set role = 'admin'$$,
  'P0001',
  'forbidden',
  'an authenticated operator cannot promote a profile to admin'
);
reset role;

set local request.jwt.claim.sub = '';
update public._test_profile_role_guard set role = 'admin';
select is(
  (select role::text from public._test_profile_role_guard),
  'admin',
  'a trusted SQL bootstrap can promote the first administrator'
);

insert into public.vehicles (id, received_at)
values ('00000000-0000-4000-8000-000000000002', now());
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
select lives_ok(
  $$select public.update_vehicle_details(
    '00000000-0000-4000-8000-000000000002', null, 'Operador teste',
    '2026-10-18 18:00:00+00', 'nota de teste'
  )$$,
  'an authenticated operator can update permitted vehicle details via RPC'
);
select throws_ok(
  $$select public.update_vehicle_details(
    '00000000-0000-4000-8000-000000000002', null, null,
    null, repeat('x', 2001)
  )$$,
  'P0001',
  'notes_too_long',
  'the vehicle-details RPC enforces the notes limit'
);
reset role;
select is(
  (select notes from public.vehicles where id = '00000000-0000-4000-8000-000000000002'),
  'nota de teste',
  'the details RPC updates only the permitted values'
);

select * from finish();
rollback;
