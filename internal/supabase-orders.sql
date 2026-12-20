-- PathForge licence orders table for Supabase.
-- Paste ALL of this into Supabase -> SQL Editor -> New query -> Run. Safe to run again.
-- Look at orders in Supabase -> Table Editor -> orders. When a payment arrives,
-- change "status" to paid and fill in "licence_key_id" (from issued_keys.csv).

create table if not exists public.orders (
  id              bigint generated always as identity primary key,
  created_at      timestamptz not null default now(),
  reference       text not null unique check (reference ~ '^PF-[A-Z0-9]{6}$'),
  plan            text not null check (plan in ('Personal', 'Business', 'Academic')),
  amount_usd      integer not null check (amount_usd >= 0),
  name            text not null check (char_length(name) between 1 and 120),
  email           text not null check (char_length(email) between 3 and 200 and email like '%@%'),
  country         text check (char_length(country) <= 80),
  organisation    text check (char_length(organisation) <= 160),
  machine         text check (char_length(machine) <= 120),
  note            text check (char_length(note) <= 600),
  status          text not null default 'awaiting_payment'
                  check (status in ('awaiting_payment', 'academic_review', 'paid', 'key_sent', 'refunded', 'cancelled')),
  paid_at         timestamptz,
  licence_key_id  text
);

create index if not exists orders_email on public.orders (lower(email));

-- Row Level Security ON with NO public policies: only api/order.js (secret key) can add orders.
alter table public.orders enable row level security;
