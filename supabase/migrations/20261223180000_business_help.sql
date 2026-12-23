-- Dec 23: setup asks whether the business is registered (LLC or other), has an EIN and a website; when it
-- doesn't, it can ask the Loro team for help (a website for $300, or registering it and its EIN). Idempotent.
alter table settings add column if not exists legal_entity text check (legal_entity is null or legal_entity in ('llc','corp','sole','none'));
alter table settings add column if not exists has_ein boolean;

-- "Yes, help me": what a business asked the Loro team for. The team calls them; handled_at when done.
create table if not exists business_help_requests (
  id bigserial primary key,
  account_id uuid not null references accounts(id) on delete cascade,
  user_id uuid references users(id) on delete set null,
  wants text not null check (wants in ('website','ein')),
  created_at timestamptz not null default now(),
  handled_at timestamptz,
  note text not null default '' check (char_length(note) <= 500)
);
create unique index if not exists business_help_open_idx on business_help_requests (account_id, wants) where handled_at is null;
alter table business_help_requests enable row level security;
