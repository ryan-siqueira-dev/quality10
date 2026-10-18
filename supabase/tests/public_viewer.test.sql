begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(14);

select ok(
  to_regprocedure('public.list_public_vehicles()') is not null,
  'the public vehicle read RPC exists'
);
select ok(
  has_function_privilege('anon', 'public.list_public_vehicles()', 'EXECUTE'),
  'anonymous visitors can call the read-only vehicle RPC'
);
select ok(
  has_function_privilege('authenticated', 'public.list_public_vehicles()', 'EXECUTE'),
  'authenticated users can call the public vehicle RPC'
);
select ok(
  (
    select prosecdef
    from pg_proc
    where oid = 'public.list_public_vehicles()'::regprocedure
  ),
  'the public RPC runs with its restricted definer privileges'
);
select is(
  (
    select string_agg(p.proargnames[s.i], ',' order by s.i)
    from pg_proc as p
    cross join lateral generate_subscripts(p.proargnames, 1) as s(i)
    where p.oid = 'public.list_public_vehicles()'::regprocedure
      and p.proargmodes[s.i] = 't'::"char"
  ),
  'id,plate,status,received_at,predicted_delivery_at,completed_at',
  'the public RPC returns only its allowlisted vehicle fields'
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

insert into public.vehicles (
  id,
  plate,
  status,
  received_at,
  predicted_delivery_at,
  completed_at,
  employee_name,
  notes
)
values
  (
    '00000000-0000-4000-8000-000000000101',
    'PUB1D23',
    'waiting',
    now(),
    now() + interval '1 hour',
    null,
    'Funcionário interno',
    'Nota privada'
  ),
  (
    '00000000-0000-4000-8000-000000000102',
    'PUB2D34',
    'ready',
    now() - interval '2 hours',
    now() - interval '1 hour',
    now() - interval '1 hour',
    'Funcionário interno',
    'Nota privada'
  ),
  (
    '00000000-0000-4000-8000-000000000103',
    'PUB3D45',
    'ready',
    now() - interval '2 days',
    now() - interval '2 days',
    now() - interval '2 days',
    'Funcionário interno',
    'Nota privada'
  );

set local role anon;
select is(
  (
    select count(*)
    from public.list_public_vehicles()
    where id in (
      '00000000-0000-4000-8000-000000000101',
      '00000000-0000-4000-8000-000000000102',
      '00000000-0000-4000-8000-000000000103'
    )
  ),
  2::bigint,
  'anonymous visitors see active and recently completed vehicles only'
);
select is(
  (
    select count(*)
    from public.list_public_vehicles()
    where id = '00000000-0000-4000-8000-000000000103'
  ),
  0::bigint,
  'anonymous visitors cannot see vehicles completed more than 24 hours ago'
);
reset role;

select * from finish();
rollback;
