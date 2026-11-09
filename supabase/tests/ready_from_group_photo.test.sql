begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(6);
insert into whatsapp_messages(message_key,chat_jid,message_ts,kind,body,media_path,interpret_with_ai) values
('ready-photo-new','ready-photo@g.us','2026-11-06T18:21:00Z','image','Teste drive pronto','ready-photo.jpg',true);
select * from claim_message_interpretation_job('ready-photo@g.us');
select finish_message_interpretation_job((select id from message_interpretation_jobs where message_id=(select id from whatsapp_messages where message_key='ready-photo-new')),1,'{"uncertain":true,"vehicles":[{"action":"ready","plate":"ABC1D23","model":"Jaecoo","color":"Prata","uncertain":true}]}');
select is((select status::text from vehicles where original_message_key='ready-photo-new'),'ready','foto com conclusão explícita cria atendimento concluído');
select is((select completed_at from vehicles where original_message_key='ready-photo-new'),'2026-11-06T18:21:00Z'::timestamptz,'usa horário da confirmação');
select is((select needs_review from vehicles where original_message_key='ready-photo-new'),false,'conclusão identificada dispensa revisão por ausência de pedido');
select is((select count(*)::int from message_interpretation_reviews r join message_interpretation_jobs j on j.id=r.job_id join whatsapp_messages m on m.id=j.message_id where m.message_key='ready-photo-new'),0,'não cria pendência desnecessária');
select is((select count(*)::int from whatsapp_outbox o join vehicles v on v.id=o.vehicle_id where v.original_message_key='ready-photo-new'),0,'confirmação recebida não gera envio');
insert into whatsapp_messages(message_key,chat_jid,message_ts,kind,body,interpret_with_ai) values('ready-unidentified','ready-photo@g.us',now(),'text','Pronto',true);
select * from claim_message_interpretation_job('ready-photo@g.us');
select finish_message_interpretation_job((select id from message_interpretation_jobs where message_id=(select id from whatsapp_messages where message_key='ready-unidentified')),1,'{"uncertain":false,"vehicles":[{"action":"ready","uncertain":false}]}');
select is((select count(*)::int from vehicles where original_message_key='ready-unidentified'),0,'texto sem foto e sem identificação exige localizar atendimento');
select * from finish();
rollback;
