begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(6);
insert into auth.users (id,email) values ('00000000-0000-4000-8000-0000000000ae','ready-test@example.com');
insert into public.whatsapp_messages (message_key,message_id,chat_jid,message_ts,kind) values ('ready-photo','ready-photo','test@g.us',now(),'image');
insert into public.vehicles (id,received_at,vin_suffix,plate,photo_path,original_message_key) values
('00000000-0000-4000-8000-000000000ae1',now(),'VD030171',null,null,'ready-photo'),
('00000000-0000-4000-8000-000000000ae2',now(),'VD030172',null,'photo.jpg',null),
('00000000-0000-4000-8000-000000000ae3',now(),null,'ABC1D23',null,null),
('00000000-0000-4000-8000-000000000ae4',now(),null,'XYZ1234','photo.jpg','ready-photo');
set local request.jwt.claim.sub = '00000000-0000-4000-8000-0000000000ae';
select public.mark_vehicle_ready('00000000-0000-4000-8000-000000000ae1');
select public.transition_vehicle('00000000-0000-4000-8000-000000000ae2','ready');
select public.mark_vehicle_ready('00000000-0000-4000-8000-000000000ae3');
select public.mark_vehicle_ready('00000000-0000-4000-8000-000000000ae4');
select public.mark_vehicle_ready('00000000-0000-4000-8000-000000000ae1');
select is((select body from whatsapp_outbox where vehicle_id='00000000-0000-4000-8000-000000000ae1'),'Pronto: VD030171','without photo sends chassis');
select is((select body from whatsapp_outbox where vehicle_id='00000000-0000-4000-8000-000000000ae2'),'Pronto: VD030172','without message sends chassis');
select is((select body from whatsapp_outbox where vehicle_id='00000000-0000-4000-8000-000000000ae3'),'Pronto: ABC1D23','plate fallback');
select is((select body from whatsapp_outbox where vehicle_id='00000000-0000-4000-8000-000000000ae4'),'Pronto','photo and usable message keep reply');
select is((select quoted_message_key from whatsapp_outbox where vehicle_id='00000000-0000-4000-8000-000000000ae1'),null::text,'standalone message is not quoted');
select is((select count(*) from whatsapp_outbox where vehicle_id='00000000-0000-4000-8000-000000000ae1'),1::bigint,'repeated completion does not duplicate');
select * from finish();
rollback;
