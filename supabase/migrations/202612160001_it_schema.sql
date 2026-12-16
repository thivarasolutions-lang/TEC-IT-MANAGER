-- TEC IT Manager : complete schema (3 tables). Run once in Supabase > SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.it_assets (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique check (code = upper(code)),      -- printed on the QR sticker, e.g. CSE-PC-001
  category      text not null default 'Computer',                     -- Computer / Printer / UPS / Projector / Network ...
  name          text,
  brand         text,
  model         text,
  serial_no     text,
  location      text,                                                 -- lab / room
  department    text,
  status        text not null default 'working' check (status in ('working','not_working','under_service','scrapped')),
  status_note   text,
  status_at     timestamptz not null default now(),
  purchase_date date,
  cost          numeric(12,2),
  warranty_until date,
  vendor        text,
  remarks       text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists it_assets_status_idx on public.it_assets (status);
create index if not exists it_assets_loc_idx    on public.it_assets (location);
create index if not exists it_assets_cat_idx    on public.it_assets (category);

-- Every status change (scan / admin / public report) is logged here.
create table if not exists public.it_events (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  code        text not null,
  from_status text,
  to_status   text,
  note        text,
  by_name     text,
  via         text                                                     -- scan / web / public / import
);
create index if not exists it_events_code_idx on public.it_events (code, at desc);
create index if not exists it_events_at_idx   on public.it_events (at desc);

create table if not exists public.it_users (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  username      text not null unique check (username = lower(username) and username ~ '^[a-z0-9._-]{3,30}$'),
  display_name  text not null,
  role          text not null check (role in ('staff','admin')),
  password_hash text not null,                                         -- PBKDF2, real password never stored
  enabled       boolean not null default true,
  token_version integer not null default 1,
  failed_count  integer not null default 0,
  locked_until  timestamptz,
  last_login_at timestamptz
);

create or replace function public.it_touch() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists it_assets_touch on public.it_assets;
create trigger it_assets_touch before update on public.it_assets for each row execute function public.it_touch();

-- Only the Edge Function (service role) may touch data. No policies on purpose = browser cannot read anything directly.
alter table public.it_assets enable row level security;
alter table public.it_events enable row level security;
alter table public.it_users  enable row level security;

notify pgrst, 'reload schema';
