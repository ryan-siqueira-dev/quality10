drop policy if exists "vehicle photos public read" on storage.objects;

drop function if exists public.is_public_vehicle_photo(text);
drop function if exists public.list_public_vehicles();

notify pgrst, 'reload schema';
