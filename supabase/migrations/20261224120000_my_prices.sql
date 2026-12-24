-- Dec 24: "Mis precios", the contractor's own price list. Each line is a job he charges for, the unit
-- he quotes it in (per job, hour, day, square foot, linear foot, room, or each) and his price for one
-- of those. Loro uses these when he doesn't say a price, ahead of what he charged before. Idempotent.
create table if not exists price_items (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  description text not null check (char_length(description) between 1 and 120),
  unit text not null check (unit in ('job','hour','day','sqft','lf','room','each')),
  unit_price_cents integer not null check (unit_price_cents between 1 and 100000000),
  trade text not null default '' check (char_length(trade) <= 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- One price per job and unit in a business ("Pintura interior" per square foot once; per room is another line).
create unique index if not exists price_items_account_job_idx on price_items (account_id, lower(description), unit);
alter table price_items enable row level security;
