-- PathForge licence activations for Supabase (PathForge CAM 5.1+).
-- Paste ALL of this into Supabase -> SQL Editor -> New query -> Run. Safe to run again.
--   activations       one row per PC that uses a licence key (filled by api/activate.js)
--   licence_controls  your settings per key (admin page): more PCs, or blocked after a refund

create table if not exists public.activations (
  id          bigint generated always as identity primary key,
  key_id      text not null check (key_id ~ '^[A-Z2-7]{6}$'),
  tier        text not null check (tier in ('A', 'P', 'B')),
  customer    text check (char_length(customer) <= 120),
  email       text check (char_length(email) <= 200),
  machine     text not null check (machine ~ '^[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$'),
  name        text check (char_length(name) <= 40),
  version     text check (char_length(version) <= 20),
  first_seen  timestamptz not null default now(),
  last_seen   timestamptz not null default now(),
  unique (key_id, machine)
);
create index if not exists activations_key on public.activations (key_id);

create table if not exists public.licence_controls (
  key_id      text primary key check (key_id ~ '^[A-Z2-7]{6}$'),
  seats       integer check (seats between 1 and 100),
  revoked     boolean not null default false,
  note        text check (char_length(note) <= 300),
  updated_at  timestamptz not null default now()
);

-- Row Level Security ON with NO public policies: only the website's server code (secret key) can read or write.
alter table public.activations enable row level security;
alter table public.licence_controls enable row level security;
