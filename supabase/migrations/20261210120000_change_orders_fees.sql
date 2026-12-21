
-- Change orders: a priced change to a project that the customer approves or declines from their
-- link, with their name as the signature. Approved amounts join the project's total and are billed
-- on the next milestone invoice. Payment-method fees are the owner's settings, never hard-coded:
-- ACH in basis points with a cap in cents (0 = no cap), card in basis points. Idempotent.

create table if not exists change_orders (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  account_id uuid not null references accounts(id) on delete cascade,
  number int not null check (number between 1 and 999),
  title text not null check (char_length(title) between 1 and 160),
  description text not null default '' check (char_length(description) <= 2000),
  amount_cents bigint not null check (amount_cents <> 0 and abs(amount_cents) <= 100000000000),
  status text not null default 'draft' check (status in ('draft','sent','approved','declined')),
  invoice_id uuid references documents(id) on delete set null,
  sent_at timestamptz,
  decided_at timestamptz,
  decided_by_name text not null default '' check (char_length(decided_by_name) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, number)
);
create index if not exists change_orders_project_idx on change_orders (project_id, number);
create index if not exists change_orders_invoice_idx on change_orders (invoice_id);
alter table change_orders enable row level security;

alter table settings add column if not exists ach_fee_bps int not null default 100 check (ach_fee_bps between 0 and 1000);
alter table settings add column if not exists ach_fee_cap_cents bigint not null default 1000 check (ach_fee_cap_cents between 0 and 10000000);
alter table settings add column if not exists card_fee_bps int not null default 285 check (card_fee_bps between 0 and 1000);
alter table settings add column if not exists stripe_ach_enabled boolean not null default false;

-- How a customer paid online and the method fee they covered, for the receipt line.
alter table documents add column if not exists pay_method text check (pay_method is null or pay_method in ('card','ach'));
alter table documents add column if not exists pay_method_fee_cents bigint not null default 0 check (pay_method_fee_cents >= 0);
