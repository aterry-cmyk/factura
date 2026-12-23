-- Dec 23: knowing when a client opened a document, notifications to the owner, and unfinished work.
-- Idempotent.

-- The client's page: the first time and the last time someone other than the business looked at it,
-- and how many separate visits (a visit = more than 30 minutes after the last one).
alter table documents add column if not exists viewed_at timestamptz;
alter table documents add column if not exists last_viewed_at timestamptz;
alter table documents add column if not exists view_count int not null default 0;

-- The provider's id for a message (Resend's email id), so its delivery/open webhooks find the document.
alter table events add column if not exists ref text check (ref is null or char_length(ref) <= 120);
create index if not exists events_ref_idx on events (ref) where ref is not null;

-- The last time a linked person wrote to Loro on WhatsApp: Loro may message them freely for 24 hours after.
alter table whatsapp_links add column if not exists last_inbound_at timestamptz;

-- iPhone (APNs) device tokens, one row per phone; a phone signed in to someone else moves to them.
create table if not exists push_devices (
  token text primary key check (token ~ '^[0-9a-f]{32,200}$'),
  user_id uuid not null references users(id) on delete cascade,
  account_id uuid not null references accounts(id) on delete cascade,
  platform text not null default 'ios' check (platform in ('ios')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists push_devices_account_idx on push_devices (account_id);
alter table push_devices enable row level security;

-- An invoice or estimate he started and didn't save: one per person, picked up from Home.
create table if not exists work_in_progress (
  user_id uuid primary key references users(id) on delete cascade,
  account_id uuid not null references accounts(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table work_in_progress enable row level security;
