begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(24);

select has_column('public', 'vehicles', 'vin', 'vehicles store the chassis number');
select has_column('public', 'vehicles', 'vin_suffix', 'vehicles store the chassis suffix shown on the windshield');

-- O trigger cria o perfil do operador a partir do usuário de autenticação.
insert into auth.users (id, email)
values ('00000000-0000-4000-8000-0000000000aa', 'vin-test@example.com');

insert into public.vehicles (id, received_at, vin, status)
values ('00000000-0000-4000-8000-0000000002a1', now(), 'LVUGTBHD6VD030171', 'waiting');

select is(
  (select vin_suffix from public.vehicles where id = '00000000-0000-4000-8000-0000000002a1'),
  'VD030171',
  'the chassis suffix is derived from the full chassis number'
);

select throws_ok(
  $$insert into public.vehicles (received_at, vin) values (now(), 'LVUGTBHD6VD0301711')$$,
  '23514',
  null,
  'a reported chassis cannot exceed 17 characters'
);

select lives_ok(
  $$insert into public.vehicles (id, received_at, vin) values ('00000000-0000-4000-8000-0000000002af', now(), 'LVUGTBHD6VD030171')$$,
  'a chassis number can have multiple wash entries'
);
delete from public.vehicles where id = '00000000-0000-4000-8000-0000000002af';

-- Veículo que entrou por lista de texto: sem foto.
insert into public.vehicles (id, received_at, vin, status)
values ('00000000-0000-4000-8000-0000000002a2', now(), 'LNNBBDEE6VC015466', 'waiting');

insert into public.whatsapp_messages (id, message_key, chat_jid, message_ts, kind, body, media_path)
values
  ('00000000-0000-4000-8000-0000000003a1', 'vin-photo-key', 'vin-group@g.us', now(), 'image', 'legenda', 'vin-photo.jpg'),
  ('00000000-0000-4000-8000-0000000003a2', 'vin-photo-key-2', 'vin-group@g.us', now(), 'image', null, 'vin-photo-2.jpg');

update public.whatsapp_messages set message_id = message_key where message_key like 'vin-photo-key%';

-- Veículo com foto individual.
insert into public.vehicles (id, received_at, vin, status, photo_message_id, photo_path, original_message_key)
values (
  '00000000-0000-4000-8000-0000000002a3',
  now(),
  'LNNBBDEE8VC013802',
  'waiting',
  '00000000-0000-4000-8000-0000000003a1',
  'vin-photo.jpg',
  'vin-photo-key'
);

insert into public.vehicles (id, received_at, vin, status)
values ('00000000-0000-4000-8000-0000000002a4', now(), 'LNNBBDEE1VC015466', 'waiting');

set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000aa';
set local role authenticated;

select isnt(
  public.mark_vehicle_ready('00000000-0000-4000-8000-0000000002a2'),
  null::uuid,
  'a vehicle that came from a list gets a confirmation'
);

select isnt(
  public.mark_vehicle_ready('00000000-0000-4000-8000-0000000002a3'),
  null::uuid,
  'a vehicle with an individual photo gets a ready reply'
);

select lives_ok(
  $$select public.transition_vehicle('00000000-0000-4000-8000-0000000002a4', 'ready')$$,
  'a list vehicle can move to ready through the status RPC'
);

reset role;

select is(
  (select count(*) from public.whatsapp_outbox where vehicle_id = '00000000-0000-4000-8000-0000000002a2'),
  1::bigint,
  'the list vehicle has a standalone confirmation'
);

select is(
  (select count(*) from public.whatsapp_outbox where vehicle_id = '00000000-0000-4000-8000-0000000002a3'),
  1::bigint,
  'the photo vehicle has exactly one outbox row'
);

select is(
  (select quoted_message_key from public.whatsapp_outbox where vehicle_id = '00000000-0000-4000-8000-0000000002a3'),
  'vin-photo-key',
  'the ready reply quotes the individual photo'
);

select is(
  (select status::text from public.vehicles where id = '00000000-0000-4000-8000-0000000002a2'),
  'ready',
  'the list vehicle still moves to ready'
);

select is(
  (select count(*) from public.whatsapp_outbox where vehicle_id = '00000000-0000-4000-8000-0000000002a4'),
  1::bigint,
  'the status RPC queues a standalone confirmation'
);

-- Foto que identifica um veículo já existente (lista) migra para ele.
insert into public.vehicles (id, received_at, status, photo_message_id, photo_path, original_message_key)
values ('00000000-0000-4000-8000-0000000002a6', now(), 'waiting', '00000000-0000-4000-8000-0000000003a2', 'vin-photo-2.jpg', 'vin-photo-key-2');

insert into public.vehicle_messages (vehicle_id, message_id, relation)
values ('00000000-0000-4000-8000-0000000002a6', '00000000-0000-4000-8000-0000000003a2', 'photo');

insert into public.vehicles (id, received_at, vin, status)
values ('00000000-0000-4000-8000-0000000002a5', now(), 'LVUGTBHD1VD022799', 'waiting');

select lives_ok(
  $$select public.merge_vehicle_into('00000000-0000-4000-8000-0000000002a6', '00000000-0000-4000-8000-0000000002a5')$$,
  'a photo vehicle merges into the list vehicle that the photo identifies'
);

select is(
  (select count(*) from public.vehicles where id = '00000000-0000-4000-8000-0000000002a6'),
  0::bigint,
  'the merged photo vehicle is removed'
);

select is(
  (select photo_message_id from public.vehicles where id = '00000000-0000-4000-8000-0000000002a5'),
  '00000000-0000-4000-8000-0000000003a2'::uuid,
  'the list vehicle receives the photo'
);

select is(
  (select count(*) from public.vehicle_messages
    where vehicle_id = '00000000-0000-4000-8000-0000000002a5'
      and message_id = '00000000-0000-4000-8000-0000000003a2'
      and relation = 'photo'),
  1::bigint,
  'the photo link moves to the list vehicle'
);

select ok(
  has_function_privilege('service_role', 'public.merge_vehicle_into(uuid,uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.merge_vehicle_into(uuid,uuid)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.merge_vehicle_into(uuid,uuid)', 'EXECUTE'),
  'only the worker can merge vehicles'
);

select ok(
  has_function_privilege('authenticated', 'public.update_vehicle_vin(uuid,text)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.update_vehicle_vin(uuid,text)', 'EXECUTE'),
  'signed-in users can correct the chassis number and anonymous visitors cannot'
);

set local role authenticated;

select throws_ok(
  $$select public.update_vehicle_vin('00000000-0000-4000-8000-0000000002a2', 'ABC')$$,
  'P0001',
  'invalid_vin',
  'an invalid chassis number is rejected'
);

select lives_ok(
  $$select public.update_vehicle_vin('00000000-0000-4000-8000-0000000002a2', 'LNNBBDEE6VC015467')$$,
  'an operator can correct the chassis number of a vehicle'
);

select throws_ok(
  $$select public.update_vehicle_vin('00000000-0000-4000-8000-0000000002a2', 'LVUGTBHD6VD030171')$$,
  'P0001',
  'vin_already_registered',
  'a chassis number already registered to another vehicle is rejected'
);

reset role;

select is(
  (select vin from public.vehicles where id = '00000000-0000-4000-8000-0000000002a2'),
  'LNNBBDEE6VC015467',
  'the corrected chassis number is stored'
);

select is(
  (select count(*) from public.vehicle_events
    where vehicle_id = '00000000-0000-4000-8000-0000000002a2' and type = 'vin_corrected'),
  1::bigint,
  'the chassis correction is recorded in the vehicle history'
);

select * from finish();
rollback;
