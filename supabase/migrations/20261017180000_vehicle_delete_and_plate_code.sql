-- 1) Formato de código de estoque (2 letras + 6 dígitos) passa a ser válido
--    além dos formatos de placa Mercosul/antiga.
alter table vehicles drop constraint vehicles_plate_format;
alter table vehicles add constraint vehicles_plate_format check (
  plate is null
  or plate ~ '^[A-Z]{3}[0-9][A-Z][0-9]{2}$'
  or plate ~ '^[A-Z]{3}[0-9]{4}$'
  or plate ~ '^[A-Z]{2}[0-9]{6}$'
);

-- 2) Exclusão de veículo restrita a administradores.
--    As filhas (vehicle_messages, vehicle_events, whatsapp_outbox) caem em cascata.
create or replace function public.delete_vehicle(p_vehicle_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'unauthorized';
  end if;

  if not public.is_admin() then
    raise exception 'forbidden';
  end if;

  delete from vehicles where id = p_vehicle_id;
  if not found then
    raise exception 'vehicle_not_found';
  end if;
end;
$$;

revoke execute on function public.delete_vehicle(uuid) from public, anon;
grant execute on function public.delete_vehicle(uuid) to authenticated;

-- 3) Administradores podem apagar fotos do bucket (fluxo de exclusão do veículo).
create policy "vehicle photos delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'vehicle-photos' and public.is_admin());

notify pgrst, 'reload schema';