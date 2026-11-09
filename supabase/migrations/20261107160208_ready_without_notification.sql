create function public.mark_vehicle_ready_without_notification(p_vehicle_id uuid)
returns uuid
language plpgsql security definer set search_path=public as $$
declare
  current_status vehicle_status;
begin
  if auth.uid() is null then raise exception 'unauthorized'; end if;
  select status into current_status from vehicles where id=p_vehicle_id for update;
  if not found then raise exception 'vehicle_not_found'; end if;
  if current_status='ready' then return p_vehicle_id; end if;
  if current_status not in ('waiting','washing','processing_error') then raise exception 'invalid_transition'; end if;

  perform 1 from whatsapp_outbox where vehicle_id=p_vehicle_id and kind='ready_reply' for update;
  if exists(select 1 from whatsapp_outbox where vehicle_id=p_vehicle_id and kind='ready_reply' and status='sending') then
    raise exception 'notification_already_sending';
  end if;
  update whatsapp_outbox set status='cancelled' where vehicle_id=p_vehicle_id and kind='ready_reply' and status in ('pending','failed');
  update vehicles set status='ready',completed_at=now(),whatsapp_send_status='not_needed' where id=p_vehicle_id;
  insert into vehicle_events(vehicle_id,type,payload,actor_id)
  values(p_vehicle_id,'status_changed',jsonb_build_object('from',current_status,'to','ready','notify_whatsapp',false),auth.uid());
  return p_vehicle_id;
end;
$$;
revoke all on function public.mark_vehicle_ready_without_notification(uuid) from public,anon;
grant execute on function public.mark_vehicle_ready_without_notification(uuid) to authenticated;
