create type vehicle_status as enum ('waiting', 'washing', 'ready', 'processing_error');
create type plate_status as enum ('confirmed', 'ocr', 'unknown', 'needs_review');
create type message_source as enum ('live', 'import');
create type message_kind as enum ('image', 'text', 'system', 'other');
create type outbox_status as enum ('pending', 'sending', 'sent', 'failed', 'cancelled');
create type outbox_kind as enum ('ready_reply');
create type job_type as enum ('ocr', 'associate');
create type job_status as enum ('pending', 'processing', 'done', 'failed');
create type user_role as enum ('admin', 'operator');
create type connection_status as enum ('disconnected', 'connecting', 'connected', 'error');
create type whatsapp_mode as enum ('simulation', 'real');
create type relation_kind as enum ('photo', 'delivery_time', 'confirmation', 'related');

create table profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text,
  role user_role not null default 'operator',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', null));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create table employees (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  whatsapp_sender_id text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index employees_whatsapp_sender_id_key
  on employees (whatsapp_sender_id)
  where whatsapp_sender_id is not null;

create table business_settings (
  id boolean primary key default true,
  business_name text not null default 'Quality 10',
  timezone text not null default 'America/Sao_Paulo',
  working_days smallint[] not null default '{1,2,3,4,5,6}',
  workday_hours int not null default 8 check (workday_hours between 1 and 24),
  association_window_minutes int not null default 15 check (association_window_minutes between 1 and 240),
  delivery_warning_minutes int not null default 30 check (delivery_warning_minutes between 1 and 720),
  low_ocr_confidence numeric(3,2) not null default 0.75 check (low_ocr_confidence between 0 and 1),
  whatsapp_group_jid text,
  whatsapp_mode whatsapp_mode not null default 'simulation',
  updated_at timestamptz,
  constraint business_settings_singleton check (id)
);

insert into business_settings (id) values (true);

create table whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  message_key text not null unique,
  message_id text,
  chat_jid text not null,
  sender_id text,
  sender_name text,
  message_ts timestamptz not null,
  kind message_kind not null,
  body text,
  media_path text,
  quoted_message_key text,
  extracted_delivery_time timestamptz,
  source message_source not null default 'live',
  created_at timestamptz not null default now()
);

create index whatsapp_messages_chat_ts_idx on whatsapp_messages (chat_jid, message_ts desc);
create index whatsapp_messages_sender_idx on whatsapp_messages (sender_id);
create index whatsapp_messages_quoted_idx on whatsapp_messages (quoted_message_key);

create table vehicles (
  id uuid primary key default gen_random_uuid(),
  plate text,
  plate_raw text,
  plate_status plate_status not null default 'unknown',
  photo_message_id uuid references whatsapp_messages (id) on delete set null,
  photo_path text,
  employee_id uuid references employees (id) on delete set null,
  employee_name text,
  received_at timestamptz not null,
  predicted_delivery_at timestamptz,
  washing_started_at timestamptz,
  completed_at timestamptz,
  status vehicle_status not null default 'waiting',
  source message_source not null default 'live',
  historical boolean not null default false,
  original_message_key text references whatsapp_messages (message_key) on delete set null,
  ocr_confidence numeric(4,3),
  whatsapp_send_status text,
  needs_review boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint vehicles_plate_format check (
    plate is null or plate ~ '^[A-Z]{3}[0-9][A-Z][0-9]{2}$' or plate ~ '^[A-Z]{3}[0-9]{4}$'
  ),
  constraint vehicles_ready_requires_completed check (
    status <> 'ready' or historical or completed_at is not null
  )
);

create index vehicles_status_idx on vehicles (status);
create index vehicles_received_idx on vehicles (received_at desc);
create index vehicles_plate_idx on vehicles (plate);
create index vehicles_predicted_idx on vehicles (predicted_delivery_at);
create index vehicles_review_idx on vehicles (needs_review) where needs_review;

create table vehicle_messages (
  vehicle_id uuid not null references vehicles (id) on delete cascade,
  message_id uuid not null references whatsapp_messages (id) on delete cascade,
  relation relation_kind not null default 'related',
  primary key (vehicle_id, message_id)
);

create table vehicle_events (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references vehicles (id) on delete cascade,
  type text not null,
  payload jsonb not null default '{}',
  actor_id uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index vehicle_events_vehicle_idx on vehicle_events (vehicle_id, created_at desc);

create table whatsapp_outbox (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid references vehicles (id) on delete cascade,
  kind outbox_kind not null default 'ready_reply',
  quoted_message_key text,
  body text not null default 'Pronto ✅',
  status outbox_status not null default 'pending',
  attempts int not null default 0,
  max_attempts int not null default 5,
  idempotency_key text not null unique,
  last_error text,
  requested_at timestamptz not null default now(),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index whatsapp_outbox_status_idx on whatsapp_outbox (status, requested_at);

create table processing_jobs (
  id uuid primary key default gen_random_uuid(),
  type job_type not null,
  status job_status not null default 'pending',
  payload jsonb not null default '{}',
  result jsonb,
  error text,
  attempts int not null default 0,
  locked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index processing_jobs_status_idx on processing_jobs (status, created_at);

create table whatsapp_connection_state (
  id boolean primary key default true,
  mode whatsapp_mode not null default 'simulation',
  status connection_status not null default 'disconnected',
  last_connected_at timestamptz,
  last_error text,
  updated_at timestamptz,
  constraint whatsapp_connection_state_singleton check (id)
);

insert into whatsapp_connection_state (id) values (true);

create or replace function touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_touch before update on profiles
  for each row execute function touch_updated_at();
create trigger employees_touch before update on employees
  for each row execute function touch_updated_at();
create trigger business_settings_touch before update on business_settings
  for each row execute function touch_updated_at();
create trigger vehicles_touch before update on vehicles
  for each row execute function touch_updated_at();
create trigger whatsapp_outbox_touch before update on whatsapp_outbox
  for each row execute function touch_updated_at();
create trigger processing_jobs_touch before update on processing_jobs
  for each row execute function touch_updated_at();
create trigger whatsapp_connection_state_touch before update on whatsapp_connection_state
  for each row execute function touch_updated_at();
