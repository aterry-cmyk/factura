-- Dec 24: support tickets. A signed-in person writes to the Loro team from Más → Soporte (the website
-- and the apps); the team answers from /admin/support and the answer shows under his message.
-- Deleted with the business, and with the person when they delete their own sign-in. Idempotent.
create table if not exists support_tickets (
  id uuid primary key default gen_random_uuid(),
  -- The number he sees ("S-0012"): one counter for everyone, so the team can say it on the phone.
  seq bigserial not null unique,
  account_id uuid not null references accounts(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  topic text not null default 'problem' check (topic in ('problem','question','idea')),
  message text not null check (char_length(message) between 5 and 2000),
  -- Where he was and what he was using, as his app reported it (all optional).
  screen text not null default '' check (char_length(screen) <= 80),
  app_version text not null default '' check (char_length(app_version) <= 40),
  device text not null default '' check (char_length(device) <= 80),
  platform text not null default 'web' check (platform in ('ios','android','web')),
  status text not null default 'open' check (status in ('open','answered','closed')),
  reply text not null default '' check (char_length(reply) <= 4000),
  answered_by uuid references users(id) on delete set null,
  answered_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists support_tickets_user_idx on support_tickets (user_id, created_at desc);
create index if not exists support_tickets_open_idx on support_tickets (status, created_at desc);
alter table support_tickets enable row level security;
