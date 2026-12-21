
-- Dec 18: WhatsApp. A person links their WhatsApp by sending Loro's number a one-time code from the
-- app: the number it arrives from is theirs. One number, one person. Only the code's SHA-256 is stored.
create table if not exists whatsapp_links (
  user_id uuid primary key references users(id) on delete cascade,
  account_id uuid not null references accounts(id) on delete cascade,
  phone text check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$'),
  verified_at timestamptz,
  code_hash text,
  code_expires_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists whatsapp_links_phone_idx on whatsapp_links (phone) where verified_at is not null;
alter table whatsapp_links enable row level security;

-- What a WhatsApp conversation is waiting for: answers to questions, a price, a client's contact, Send.
create table if not exists whatsapp_threads (
  phone text primary key,
  user_id uuid not null references users(id) on delete cascade,
  account_id uuid not null references accounts(id) on delete cascade,
  state jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
alter table whatsapp_threads enable row level security;

-- Messages already handled: Telnyx retries a webhook it thinks failed.
create table if not exists whatsapp_inbound (
  sid text primary key,
  created_at timestamptz not null default now()
);
alter table whatsapp_inbound enable row level security;

-- A client who agreed to get WhatsApp messages from Loro's number.
alter table customers add column if not exists whatsapp_ok boolean not null default false;
alter table customers add column if not exists whatsapp_ok_at timestamptz;

alter table usage_events drop constraint if exists usage_events_kind_check;
alter table usage_events add constraint usage_events_kind_check
  check (kind in ('ai_request','document','voice_chars','email','sms','payment','whatsapp','transcribe_seconds'));
