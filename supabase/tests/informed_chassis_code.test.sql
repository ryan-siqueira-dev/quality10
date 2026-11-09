begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(16);
insert into public.whatsapp_messages(message_key,chat_jid,message_ts,kind,body,media_path,interpret_with_ai) values
('reported-code-nine','reported-code@g.us','2026-11-09T15:38:18Z','image','Chassi: VD0662334 - lavagem de entrega sexta às 14:00','reported-code.jpg',true);
select * from public.claim_message_interpretation_job('reported-code@g.us');
select lives_ok($$select public.finish_message_interpretation_job((select j.id from public.message_interpretation_jobs j join public.whatsapp_messages m on m.id=j.message_id where m.message_key='reported-code-nine'),1,'{"uncertain":false,"vehicles":[{"action":"upsert","vin":"VD0662334","model":"Omoda","color":"Branco","notes":"lavagem de entrega","predictedDeliveryAt":"2026-11-13T14:00:00-03:00","uncertain":false}]}'::jsonb)$$,'aceita chassi informado com nove caracteres');
select is((select vin from public.vehicles where original_message_key='reported-code-nine'),'VD0662334','guarda o código inteiro');
select is((select needs_review from public.vehicles where original_message_key='reported-code-nine'),false,'comprimento do código não exige revisão');
select is((select predicted_delivery_at from public.vehicles where original_message_key='reported-code-nine'),'2026-11-13T14:00:00-03:00'::timestamptz,'preserva previsão de entrega');
select is((select count(*)::int from public.message_interpretation_reviews r join public.message_interpretation_jobs j on j.id=r.job_id join public.whatsapp_messages m on m.id=j.message_id where m.message_key='reported-code-nine'),0,'não envia cadastro válido para revisão');
insert into public.whatsapp_messages(message_key,chat_jid,message_ts,kind,body,interpret_with_ai) values ('reported-code-ready','reported-code@g.us',now(),'text','Pronto VD0662334',true);
select * from public.claim_message_interpretation_job('reported-code@g.us');
select lives_ok($$select public.finish_message_interpretation_job((select j.id from public.message_interpretation_jobs j join public.whatsapp_messages m on m.id=j.message_id where m.message_key='reported-code-ready'),1,'{"uncertain":false,"vehicles":[{"action":"ready","vin":"VD0662334","uncertain":false}]}'::jsonb)$$,'localiza atendimento pelo código inteiro');
select is((select status::text from public.vehicles where original_message_key='reported-code-nine'),'ready','conclui o atendimento correto');
select throws_ok($$insert into public.vehicles(vin,received_at) values ('VD066233I',now())$$,'23514',null,'não aceita caracteres proibidos');
select throws_ok($$insert into public.vehicles(vin,received_at) values ('LVUGTBHD6VD0301711',now())$$,'23514',null,'não aceita código acima de dezessete caracteres');
select lives_ok($$insert into public.vehicles(vin,received_at) values ('LVUGTBHD6VD030171',now())$$,'continua aceitando VIN completo');
-- A repeated identifier is a distinct wash entry, not a unique vehicle key.
insert into public.whatsapp_messages(message_key,chat_jid,message_ts,kind,body,interpret_with_ai) values ('reported-code-repeat','reported-code@g.us',now(),'text','Chassi VD0662334',true);
select * from public.claim_message_interpretation_job('reported-code@g.us');
select lives_ok($$select public.finish_message_interpretation_job((select j.id from public.message_interpretation_jobs j join public.whatsapp_messages m on m.id=j.message_id where m.message_key='reported-code-repeat'),1,'{"uncertain":false,"vehicles":[{"action":"upsert","vin":"VD0662334","predictedDeliveryAt":"2026-11-13T14:00:00-03:00","uncertain":false}]}'::jsonb)$$,'novo pedido com mesmo código é permitido');
select is((select count(*)::int from public.vehicles where vin='VD0662334'),2,'mesmo código mantém atendimentos separados');
-- Existing review and correction RPCs must accept the whole reported code too.
insert into auth.users(id,email) values ('00000000-0000-4000-8000-000000000091','reported-code@example.com');
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000091';
insert into public.whatsapp_messages(message_key,chat_jid,message_ts,kind,body,interpret_with_ai) values ('reported-code-review','reported-code@g.us',now(),'text','Chassi VD0662335',true);
insert into public.message_interpretation_reviews(job_id,ordinal,proposal,reason)
select j.id,0,'{"action":"upsert","vin":"VD0662335","predictedDeliveryAt":"2026-11-13T14:00:00-03:00"}'::jsonb,'identificação inválida' from public.message_interpretation_jobs j join public.whatsapp_messages m on m.id=j.message_id where m.message_key='reported-code-review';
select lives_ok($$select public.resolve_message_interpretation_review((select r.id from public.message_interpretation_reviews r join public.message_interpretation_jobs j on j.id=r.job_id join public.whatsapp_messages m on m.id=j.message_id where m.message_key='reported-code-review'),true,null)$$,'revisão aceita código informado integral');
select is((select vin from public.vehicles where original_message_key='reported-code-review'),'VD0662335','revisão preserva todos os caracteres');
select lives_ok($$select public.update_vehicle_vin((select id from public.vehicles where original_message_key='reported-code-review'),'VD0662336')$$,'correção aceita código de nove caracteres');
select is((select vin from public.vehicles where original_message_key='reported-code-review'),'VD0662336','correção não trunca o código');
select * from finish();
rollback;
