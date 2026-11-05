-- One shared reminder; a completion covers all scheduled days up to that date.
create table public.showroom_state (
  id boolean primary key default true check (id),
  started_on date not null,
  completed_on date
);
alter table public.showroom_state enable row level security;
insert into public.showroom_state (id, started_on)
values (true, (now() at time zone 'America/Sao_Paulo')::date);

create function public.showroom_due_date(p_today date, p_started_on date, p_completed_on date)
returns date language sql immutable set search_path = '' as $$
  select max(day::date)
  from generate_series(greatest(p_today - 6, p_started_on)::timestamp, p_today::timestamp, interval '1 day') as day
  where extract(isodow from day) in (1, 3, 5)
    and (p_completed_on is null or day::date > p_completed_on);
$$;

create function public.showroom_pending()
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'unauthorized'; end if;
  return (select public.showroom_due_date((now() at time zone 'America/Sao_Paulo')::date, started_on, completed_on) is not null from public.showroom_state where id);
end;
$$;

create function public.complete_showroom()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_state public.showroom_state%rowtype;
  v_due date;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if auth.uid() is null then raise exception 'unauthorized'; end if;
  select * into strict v_state from public.showroom_state where id for update;
  v_due := public.showroom_due_date(v_today, v_state.started_on, v_state.completed_on);
  if v_due is null then return; end if;
  insert into public.whatsapp_outbox (body, idempotency_key)
  values ('Showroom feito', 'showroom:' || v_due::text)
  on conflict (idempotency_key) do nothing;
  update public.showroom_state set completed_on = v_today where id;
end;
$$;
revoke all on function public.showroom_due_date(date, date, date) from public, anon, authenticated;
revoke all on function public.showroom_pending() from public, anon;
revoke all on function public.complete_showroom() from public, anon;
grant execute on function public.showroom_pending(), public.complete_showroom() to authenticated;
