-- Retain the functions and existing records, but remove the panel's creation privileges.
revoke execute on function public.create_manual_vehicle(text, text, uuid, text, timestamptz, text) from authenticated;
revoke execute on function public.create_manual_photo_vehicle(text, timestamptz) from authenticated;

drop policy if exists "manual vehicle photo upload" on storage.objects;
drop policy if exists "manual vehicle photo cleanup" on storage.objects;
