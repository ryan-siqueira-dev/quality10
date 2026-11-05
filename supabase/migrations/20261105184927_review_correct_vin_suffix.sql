-- Apply an operator's correction in the same transaction as the existing validation.
create function public.resolve_message_interpretation_review_with_suffix(
  p_review_id uuid, p_accept boolean, p_vehicle_id uuid, p_vin_suffix text
) returns uuid language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'unauthorized'; end if;
  if p_accept and p_vin_suffix is not null then
    update public.message_interpretation_reviews
    set proposal = jsonb_set(proposal, '{vinSuffix}', to_jsonb(p_vin_suffix))
    where id = p_review_id and status = 'pending';
  end if;
  return public.resolve_message_interpretation_review(p_review_id, p_accept, p_vehicle_id);
end;
$$;
revoke all on function public.resolve_message_interpretation_review_with_suffix(uuid, boolean, uuid, text) from public, anon;
grant execute on function public.resolve_message_interpretation_review_with_suffix(uuid, boolean, uuid, text) to authenticated;
