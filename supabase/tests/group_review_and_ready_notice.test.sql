begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(10);

insert into auth.users(id,email) values ('b4610000-0000-4000-8000-000000000001', 'review-group@example.com');
set local request.jwt.claim.sub = 'b4610000-0000-4000-8000-000000000001';

insert into public.whatsapp_messages(message_key, chat_jid, kind, message_ts) values
  ('scope-origin-main', 'scope-main@g.us', 'text', now()),
  ('scope-origin-test', 'scope-test@g.us', 'text', now()),
  ('scope-linked-test', 'scope-test@g.us', 'text', now());
insert into public.vehicles(id, plate, received_at, original_message_key) values
  ('b4610000-0000-4000-8000-000000000010', 'QQQ1111', now(), 'scope-origin-main'),
  ('b4610000-0000-4000-8000-000000000011', 'QQQ1111', now(), 'scope-origin-test'),
  ('b4610000-0000-4000-8000-000000000012', 'QQQ2222', now(), null);
insert into public.vehicle_messages(vehicle_id, message_id, relation)
  select 'b4610000-0000-4000-8000-000000000012', id, 'related'
  from public.whatsapp_messages where message_key = 'scope-linked-test';

insert into public.whatsapp_messages(message_key,chat_jid,kind,message_ts,interpret_with_ai)
  values ('scope-review','scope-main@g.us','text',now(),true);
insert into public.message_interpretation_reviews(id,job_id,ordinal,reason,proposal)
  select 'b4610000-0000-4000-8000-000000000020',j.id,0,'conclusão incerta','{"action":"ready"}'
  from public.message_interpretation_jobs j join public.whatsapp_messages m on m.id=j.message_id
  where m.message_key='scope-review';

select throws_ok($$select public.resolve_message_interpretation_review_with_suffix(
  'b4610000-0000-4000-8000-000000000020',true,'b4610000-0000-4000-8000-000000000011',null)$$,
  'P0001','vehicle_group_mismatch','revisão não conclui veículo originado em outro grupo');
select throws_ok($$select public.resolve_message_interpretation_review(
  'b4610000-0000-4000-8000-000000000020',true,'b4610000-0000-4000-8000-000000000012')$$,
  'P0001','vehicle_group_mismatch','vínculo também impede a associação cruzada pela RPC direta');

select public.mark_vehicle_ready('b4610000-0000-4000-8000-000000000010');
select lives_ok($$select public.resolve_message_interpretation_review(
  'b4610000-0000-4000-8000-000000000020',true,'b4610000-0000-4000-8000-000000000010')$$,
  'operador pode concluir revisão escolhendo o veículo do grupo');
select is((select status::text from public.whatsapp_outbox where vehicle_id='b4610000-0000-4000-8000-000000000010'),
  'cancelled','confirmação humana cancela aviso pendente');
select is((select whatsapp_send_status from public.vehicles where id='b4610000-0000-4000-8000-000000000010'),
  'cancelled','veículo mostra o cancelamento feito pela revisão');

select public.mark_vehicle_ready('b4610000-0000-4000-8000-000000000011');
update public.whatsapp_outbox set status='failed' where vehicle_id='b4610000-0000-4000-8000-000000000011';
update public.vehicles set whatsapp_send_status='failed' where id='b4610000-0000-4000-8000-000000000011';
insert into public.whatsapp_messages(message_key,chat_jid,kind,message_ts,interpret_with_ai,quoted_message_key)
  values ('scope-auto','scope-test@g.us','text',now(),true,'scope-origin-test');
select public.finish_message_interpretation_job(j.id,j.attempts,'{"uncertain":false,"vehicles":[{"action":"ready","uncertain":false}]}')
  from public.claim_message_interpretation_job('scope-test@g.us') j;
select is((select status::text from public.whatsapp_outbox where vehicle_id='b4610000-0000-4000-8000-000000000011'),
  'cancelled','confirmação recebida cancela aviso com falha');
select is((select whatsapp_send_status from public.vehicles where id='b4610000-0000-4000-8000-000000000011'),
  'cancelled','veículo mostra o cancelamento automático');
select throws_ok($$select public.retry_outbox((select id from public.whatsapp_outbox where vehicle_id='b4610000-0000-4000-8000-000000000011'))$$,
  'P0001','outbox_not_retryable','aviso cancelado pelo grupo não volta à fila');

select results_eq($$select plate from public.interpretation_review_vehicle_candidates('scope-main@g.us', '{}')
  where id in ('b4610000-0000-4000-8000-000000000010','b4610000-0000-4000-8000-000000000011','b4610000-0000-4000-8000-000000000012')$$,
  $$values ('QQQ1111'::text)$$, 'painel só oferece veículos compatíveis com o grupo');
select ok(not has_function_privilege('anon','public.interpretation_review_vehicle_candidates(text,uuid[])','execute'),
  'candidatos da revisão exigem autenticação');
select * from finish();
rollback;
