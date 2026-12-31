-- Factura: one owner, one database. Idempotent: safe to run again.
create extension if not exists pgcrypto;

create table if not exists settings (
  id int primary key default 1 check (id = 1),
  business_name text not null default '',
  owner_name text not null default '',
  address text not null default '',
  phone text not null default '',
  email text not null default '',
  website text not null default '',
  logo bytea,
  logo_type text,
  lang text not null default 'es' check (lang in ('es','en')),
  state text not null default '',
  tax_enabled boolean not null default false,
  tax_rate numeric(6,3) not null default 0 check (tax_rate >= 0 and tax_rate <= 30),
  due_days int not null default 15 check (due_days between 0 and 120),
  reminder_days int not null default 7 check (reminder_days in (0,3,7,14,30)),
  late_fee jsonb not null default '{"type":"none"}',
  payment_methods jsonb not null default '{}',
  next_invoice_no int not null default 1,
  next_estimate_no int not null default 1,
  onboarded boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into settings (id) values (1) on conflict (id) do nothing;

create table if not exists customers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  company text not null default '',
  email text not null default '',
  phone text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists customers_name_idx on customers (lower(name));

create table if not exists documents (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('invoice','estimate')),
  number text not null unique,
  status text not null default 'draft' check (status in ('draft','sent','paid','void','accepted')),
  customer_id uuid references customers(id) on delete set null,
  customer jsonb not null,
  business jsonb not null,
  lang text not null default 'es' check (lang in ('es','en')),
  items jsonb not null,
  state text not null default '',
  tax_rate numeric(6,3) not null default 0,
  subtotal_cents bigint not null,
  tax_cents bigint not null,
  total_cents bigint not null,
  issue_date date not null,
  due_date date not null,
  reminder_days int not null default 0,
  late_fee jsonb not null default '{"type":"none"}',
  payment_methods jsonb not null default '{}',
  notes text not null default '',
  transcript text not null default '',
  ai_model text,
  prompt_version text,
  public_token text not null unique,
  sent_at timestamptz,
  paid_at timestamptz,
  last_reminder_at timestamptz,
  reminder_count int not null default 0,
  converted_from uuid references documents(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists documents_created_idx on documents (created_at desc);
create index if not exists documents_status_idx on documents (status, kind);

create table if not exists events (
  id bigserial primary key,
  document_id uuid references documents(id) on delete cascade,
  kind text not null,
  detail text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists events_doc_idx on events (document_id, created_at desc);

-- Supabase exposes tables through its REST API; this app only talks to Postgres directly from
-- the server, so lock the REST side out completely: RLS on, no policies.
alter table settings enable row level security;
alter table customers enable row level security;
alter table documents enable row level security;
alter table events enable row level security;

-- Voice: the owner's country sets the Spanish the app listens for and speaks in. Idempotent.
alter table settings add column if not exists country text not null default 'US';
alter table settings add column if not exists voice_on boolean not null default true;

-- Azure voices come as a woman's and a man's for each country; the owner picks one. Idempotent.
alter table settings add column if not exists voice_gender text not null default 'female';
alter table settings drop constraint if exists settings_voice_gender_check;
alter table settings add constraint settings_voice_gender_check check (voice_gender in ('female','male'));

-- Waitlist from the public website (loro-ai). Written only by the site's server function with the
-- service key; RLS is on with no policies, so the public API keys can't read or write it.
create table if not exists waitlist (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (char_length(email) between 3 and 254),
  name text check (name is null or char_length(name) <= 120),
  trade text check (trade is null or char_length(trade) <= 60),
  lang text not null default 'es' check (lang in ('es','en')),
  created_at timestamptz not null default now()
);
alter table waitlist enable row level security;

-- Loro AI accounts: every business is an account with its own settings, customers and documents.
-- People sign in with an email and a password (scrypt hash). The data that existed before this
-- migration becomes one account with no owner yet; the original owner claims it once with the old
-- OWNER_PASSWORD (app/claim) and becomes the platform admin. Idempotent.

create table if not exists accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null default '' check (char_length(name) <= 120),
  plan text not null default 'trial' check (plan in ('trial','pro','comped')),
  status text not null default 'active' check (status in ('active','suspended')),
  trial_ends_at timestamptz not null default now() + interval '14 days',
  monthly_fee_cents int not null default 0 check (monthly_fee_cents between 0 and 10000000),
  billing_email text not null default '' check (char_length(billing_email) <= 254),
  billing_notes text not null default '' check (char_length(billing_notes) <= 2000),
  created_at timestamptz not null default now()
);

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email) and char_length(email) between 3 and 254),
  name text not null default '' check (char_length(name) <= 120),
  password_hash text not null,
  is_admin boolean not null default false,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);

create table if not exists memberships (
  account_id uuid not null references accounts(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner','member')),
  created_at timestamptz not null default now(),
  primary key (account_id, user_id)
);
create index if not exists memberships_user_idx on memberships (user_id);

-- The cookie holds a random token; only its SHA-256 is stored.
create table if not exists sessions (
  id text primary key,
  user_id uuid not null references users(id) on delete cascade,
  account_id uuid not null references accounts(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_seen_at timestamptz not null default now()
);
create index if not exists sessions_user_idx on sessions (user_id);

-- One-time links: password resets (made by an admin until email is connected) and invitations.
create table if not exists auth_tokens (
  id text primary key,
  purpose text not null check (purpose in ('reset','invite')),
  user_id uuid references users(id) on delete cascade,
  email text not null default '',
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);

-- Failed sign-ins and sign-ups, to slow down guessing.
create table if not exists auth_attempts (
  id bigserial primary key,
  key text not null,
  created_at timestamptz not null default now()
);
create index if not exists auth_attempts_key_idx on auth_attempts (key, created_at desc);

-- What each account used, for plans and for the admin's billing view.
create table if not exists usage_events (
  id bigserial primary key,
  account_id uuid not null references accounts(id) on delete cascade,
  kind text not null check (kind in ('ai_request','document','voice_chars','email','sms')),
  quantity int not null default 1 check (quantity >= 0),
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists usage_events_account_idx on usage_events (account_id, created_at desc);

-- Platform switches the admin changes from the app.
create table if not exists platform (
  id int primary key default 1 check (id = 1),
  signups_open boolean not null default false
);
insert into platform (id) values (1) on conflict (id) do nothing;

-- Settings: one row per account instead of the single row with id 1.
alter table settings add column if not exists account_id uuid references accounts(id) on delete cascade;
alter table settings drop constraint if exists settings_id_check;
create sequence if not exists settings_id_seq owned by settings.id;
select setval('settings_id_seq', greatest((select coalesce(max(id), 1) from settings), 1));
alter table settings alter column id set default nextval('settings_id_seq');
alter table settings add column if not exists trade text not null default '' check (char_length(trade) <= 60);

alter table customers add column if not exists account_id uuid references accounts(id) on delete cascade;
alter table documents add column if not exists account_id uuid references accounts(id) on delete cascade;

-- Everything that existed before becomes one unclaimed account.
do $$
declare acct uuid;
begin
  if exists (select 1 from settings where account_id is null)
     or exists (select 1 from documents where account_id is null)
     or exists (select 1 from customers where account_id is null) then
    insert into accounts (name, plan)
      select coalesce(nullif((select business_name from settings order by id limit 1), ''), 'Mi negocio'), 'comped'
      returning id into acct;
    update settings set account_id = acct where account_id is null;
    update customers set account_id = acct where account_id is null;
    update documents set account_id = acct where account_id is null;
  end if;
end $$;

-- settings.account_id stays nullable: the first migration re-inserts row 1 when the schema is
-- re-applied (tests do that), and Postgres checks NOT NULL before ON CONFLICT. The app always sets it.
alter table customers alter column account_id set not null;
alter table documents alter column account_id set not null;
create unique index if not exists settings_account_idx on settings (account_id);
create index if not exists customers_account_idx on customers (account_id, lower(name));
create index if not exists documents_account_idx on documents (account_id, created_at desc);

-- Numbers are unique inside an account; two businesses both have an F-0001.
alter table documents drop constraint if exists documents_number_key;
create unique index if not exists documents_account_number_idx on documents (account_id, number);

alter table accounts enable row level security;
alter table users enable row level security;
alter table memberships enable row level security;
alter table sessions enable row level security;
alter table auth_tokens enable row level security;
alter table auth_attempts enable row level security;
alter table usage_events enable row level security;
alter table platform enable row level security;

-- Customers accept estimates from their link, and pay invoices online through Stripe Connect.
-- Idempotent.
alter table documents add column if not exists accepted_at timestamptz;
alter table documents add column if not exists accepted_by text check (accepted_by is null or char_length(accepted_by) <= 120);
alter table documents add column if not exists paid_via text check (paid_via is null or paid_via in ('manual','online'));
alter table documents add column if not exists paid_amount_cents bigint;
alter table documents add column if not exists stripe_session_id text;
alter table documents add column if not exists stripe_payment_intent text;

-- Each business connects its own Stripe account (Express); money goes to them, Loro keeps a fee.
alter table settings add column if not exists stripe_account_id text;
alter table settings add column if not exists stripe_charges_enabled boolean not null default false;
alter table settings add column if not exists stripe_details_submitted boolean not null default false;

-- Online payments count as usage, with the amount and Loro's fee, for the admin's view.
alter table usage_events add column if not exists amount_cents bigint not null default 0;
alter table usage_events add column if not exists fee_cents bigint not null default 0;
alter table usage_events drop constraint if exists usage_events_kind_check;
alter table usage_events add constraint usage_events_kind_check
  check (kind in ('ai_request','document','voice_chars','email','sms','payment'));

-- Stripe can send the same event more than once; each is handled once.
create table if not exists stripe_events (
  id text primary key,
  type text not null,
  received_at timestamptz not null default now()
);
alter table stripe_events enable row level security;

-- Projects: the job between the estimate and the invoices. A project belongs to a customer, is
-- paid in milestones (each one becomes an invoice when its work is marked done), and carries a
-- checklist whose photos the customer sees on their progress link. Idempotent.

create table if not exists projects (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  customer_id uuid references customers(id) on delete set null,
  customer jsonb not null default '{}',
  name text not null check (char_length(name) between 1 and 160),
  description text not null default '' check (char_length(description) <= 4000),
  status text not null default 'active' check (status in ('active','done','cancelled')),
  total_cents bigint not null check (total_cents >= 0 and total_cents <= 100000000000),
  lang text not null default 'es' check (lang in ('es','en')),
  estimate_id uuid references documents(id) on delete set null,
  public_token text not null unique,
  plan_source text not null default 'template' check (plan_source in ('ai','template','owner')),
  ai_model text,
  prompt_version text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists projects_account_idx on projects (account_id, created_at desc);

create table if not exists milestones (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  account_id uuid not null references accounts(id) on delete cascade,
  position int not null check (position between 0 and 99),
  name text not null check (char_length(name) between 1 and 160),
  amount_cents bigint not null check (amount_cents >= 0),
  status text not null default 'pending' check (status in ('pending','invoiced','paid')),
  invoice_id uuid references documents(id) on delete set null,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  unique (project_id, position)
);
create index if not exists milestones_invoice_idx on milestones (invoice_id);

create table if not exists checklist_items (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  milestone_id uuid references milestones(id) on delete set null,
  account_id uuid not null references accounts(id) on delete cascade,
  position int not null check (position between 0 and 999),
  text text not null check (char_length(text) between 1 and 200),
  done_at timestamptz,
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists checklist_project_idx on checklist_items (project_id, position);

-- Progress photos: the owner's own pictures, stored as the shrunk JPEG the browser sends.
create table if not exists project_photos (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  item_id uuid references checklist_items(id) on delete set null,
  account_id uuid not null references accounts(id) on delete cascade,
  data bytea not null,
  type text not null check (type in ('image/jpeg','image/png','image/webp')),
  bytes int not null check (bytes between 1 and 2500000),
  created_at timestamptz not null default now()
);
create index if not exists project_photos_project_idx on project_photos (project_id, created_at desc);

create table if not exists project_events (
  id bigserial primary key,
  project_id uuid not null references projects(id) on delete cascade,
  kind text not null,
  detail text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists project_events_idx on project_events (project_id, created_at desc);

alter table projects enable row level security;
alter table milestones enable row level security;
alter table checklist_items enable row level security;
alter table project_photos enable row level security;
alter table project_events enable row level security;

-- The P&L side of a project: what was spent (by cost code), the budget per code, the crew with its
-- wages and burden, and the prices looked up online. Idempotent.

create table if not exists workers (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  role text not null default 'other' check (role in ('foreman','journeyman','laborer','other')),
  hourly_cents int not null default 0 check (hourly_cents between 0 and 100000),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists workers_account_idx on workers (account_id, active, lower(name));

-- The owner's own burden on wages, in percent: workers' comp, liability, payroll taxes.
alter table settings add column if not exists labor_burden jsonb not null default '{"workersComp":0,"liability":0,"payrollTax":0}';

create table if not exists project_budgets (
  project_id uuid not null references projects(id) on delete cascade,
  account_id uuid not null references accounts(id) on delete cascade,
  code text not null check (code in ('labor','materials','subs','other')),
  estimated_cents bigint not null default 0 check (estimated_cents >= 0),
  primary key (project_id, code)
);

create table if not exists project_costs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  account_id uuid not null references accounts(id) on delete cascade,
  code text not null check (code in ('labor','materials','subs','other')),
  amount_cents bigint not null check (amount_cents >= 0 and amount_cents <= 100000000000),
  description text not null default '' check (char_length(description) <= 300),
  vendor text not null default '' check (char_length(vendor) <= 120),
  spent_on date not null,
  source text not null default 'typed' check (source in ('typed','voice','receipt')),
  receipt_photo_id uuid references project_photos(id) on delete set null,
  worker_id uuid references workers(id) on delete set null,
  hours numeric(7,2) check (hours is null or (hours >= 0 and hours <= 1000)),
  created_at timestamptz not null default now()
);
create index if not exists project_costs_project_idx on project_costs (project_id, spent_on desc);
create index if not exists project_costs_account_idx on project_costs (account_id, spent_on desc);

-- Prices looked up online, with where each one was found and when.
create table if not exists price_lookups (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  query text not null check (char_length(query) between 1 and 200),
  results jsonb not null default '[]',
  created_at timestamptz not null default now()
);
create index if not exists price_lookups_account_idx on price_lookups (account_id, created_at desc);

alter table workers enable row level security;
alter table project_budgets enable row level security;
alter table project_costs enable row level security;
alter table price_lookups enable row level security;

-- The control center: clients with an address and notes, a project's schedule (start date, days
-- and dates per milestone), the proposal Loro builds with the owner, and the owner's markup
-- and contingency rules. Idempotent.

alter table customers add column if not exists address text not null default '' check (char_length(address) <= 300);
alter table customers add column if not exists notes text not null default '' check (char_length(notes) <= 2000);

alter table projects add column if not exists starts_on date;
alter table projects add column if not exists proposal jsonb;
alter table milestones add column if not exists days int check (days is null or (days between 1 and 365));
alter table milestones add column if not exists starts_on date;
alter table milestones add column if not exists ends_on date;

alter table settings add column if not exists markup_percent numeric(6,2) not null default 0 check (markup_percent >= 0 and markup_percent <= 300);
alter table settings add column if not exists contingency_percent numeric(6,2) not null default 0 check (contingency_percent >= 0 and contingency_percent <= 100);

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

-- Dec 15: the plans are Loro Invoicing and Loro CRM (Pro becomes Loro Invoicing), and an owner can
-- invite their team: a 'team' link carries the account it joins.
alter table accounts drop constraint if exists accounts_plan_check;
update accounts set plan = 'invoicing' where plan = 'pro';
alter table accounts add constraint accounts_plan_check check (plan in ('trial','invoicing','crm','comped'));
alter table auth_tokens add column if not exists account_id uuid references accounts(id) on delete cascade;
alter table auth_tokens drop constraint if exists auth_tokens_purpose_check;
alter table auth_tokens add constraint auth_tokens_purpose_check check (purpose in ('reset','invite','team'));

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

-- Dec 22: the new sign-up. A free plan; the plan a new business asked for (paid plans are switched on
-- by the Loro team until cards are connected); and what the steps ask: birthday (optional), cell phone,
-- whether they want Loro on WhatsApp. tour_done_at = Loro's first-time guide was seen; everyone who
-- already uses Loro counts as having seen it.
alter table accounts drop constraint if exists accounts_plan_check;
alter table accounts add constraint accounts_plan_check check (plan in ('trial','free','invoicing','crm','comped'));
alter table accounts add column if not exists requested_plan text check (requested_plan is null or requested_plan in ('invoicing','crm'));
alter table users add column if not exists birthday date check (birthday is null or birthday between date '1900-01-01' and date '2020-12-31');
alter table users add column if not exists phone text not null default '' check (phone = '' or phone ~ '^\+[1-9][0-9]{7,14}$');
alter table users add column if not exists whatsapp_wanted boolean not null default false;
alter table users add column if not exists tour_done_at timestamptz;
update users set tour_done_at = coalesce(tour_done_at, created_at) where tour_done_at is null and created_at < now();

-- The voice Loro speaks with, picked by ear in Settings (an Azure voice name from lib/voice.ts
-- VOICE_CHOICES). Null: the country's woman's or man's voice, as before. Idempotent.
alter table settings add column if not exists voice_name text check (voice_name is null or char_length(voice_name) <= 80);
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
-- A business can do several kinds of work: `settings.trade` now holds its trades joined by commas
-- ("painting,drywall,flooring"). The column allowed 60 characters, which a remodeler who picks six
-- trades goes past; twelve trades need about 110.
alter table settings drop constraint if exists settings_trade_check;
alter table settings add constraint settings_trade_check check (char_length(trade) <= 200);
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
-- Dec 24: signing in with a phone number (a code by text message) and with Apple. A person no
-- longer needs an email: they have an email, a verified phone, an Apple identity, or several.
-- Idempotent.
alter table users alter column email drop not null;
alter table users add column if not exists phone_verified_at timestamptz;
alter table users add column if not exists apple_sub text check (apple_sub is null or char_length(apple_sub) between 1 and 255);
-- One person per Apple identity, and one per phone number that signs in (a phone typed at sign-up
-- and never verified signs nobody in, so two people may have typed the same one).
create unique index if not exists users_apple_sub_idx on users (apple_sub) where apple_sub is not null;
create unique index if not exists users_login_phone_idx on users (phone) where phone_verified_at is not null;

-- The code Loro texted to a number: only its hash, for ten minutes, with the wrong tries so far.
create table if not exists phone_codes (
  phone text primary key check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  code_hash text not null,
  tries integer not null default 0,
  sent_at timestamptz not null default now(),
  expires_at timestamptz not null
);
alter table phone_codes enable row level security;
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
-- Dec 24: the console's view of how well Loro writes, what people do and what it costs. Everything is
-- recorded on the server from requests the apps already make. Idempotent.

-- One row per AI call: which job it was, where it came from, how long it took, what it cost in
-- tokens, and whether the app's own checks accepted the answer on the first try. For a job (an
-- invoice or estimate written from his words, or a change to a draft) it also keeps what he said and
-- what Loro wrote, so the team can compare it with what was finally saved. That text is the
-- customer's business data: only platform admins read it, and it is deleted with the business.
create table if not exists ai_events (
  id bigserial primary key,
  account_id uuid not null references accounts(id) on delete cascade,
  user_id uuid references users(id) on delete set null,
  task text not null check (char_length(task) between 1 and 40),
  surface text not null check (surface in ('ios','android','web','whatsapp')),
  model text not null default '' check (char_length(model) <= 100),
  prompt_version text not null default '' check (char_length(prompt_version) <= 100),
  ms integer not null default 0 check (ms >= 0),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  -- How many times the model was asked: 1 = the app's checks accepted the first answer.
  attempts integer not null default 1 check (attempts between 0 and 10),
  -- ok · questions (he is asked something first) · failed (the checks never passed: "no te entendí")
  -- · not_a_job · cannot · unused (written early, not needed) · error (the provider failed).
  result text not null check (char_length(result) between 1 and 20),
  -- Loro's spoken line: true = kept, false = thrown away by the amounts check, null = none was written.
  say_ok boolean,
  transcript text check (transcript is null or char_length(transcript) <= 5000),
  output jsonb,
  -- The document this draft became (matched on the business and the words it was saved with).
  document_id uuid references documents(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists ai_events_created_idx on ai_events (created_at desc);
create index if not exists ai_events_account_idx on ai_events (account_id, created_at desc);
create index if not exists ai_events_document_idx on ai_events (document_id) where document_id is not null;
alter table ai_events enable row level security;

-- An admin's verdict on one job, read by hand: good or bad, with a note. One verdict per job.
create table if not exists ai_reviews (
  ai_event_id bigint primary key references ai_events(id) on delete cascade,
  verdict text not null check (verdict in ('good','bad')),
  note text not null default '' check (char_length(note) <= 500),
  reviewed_by uuid references users(id) on delete set null,
  reviewed_at timestamptz not null default now()
);
alter table ai_reviews enable row level security;

-- What a person did that isn't already in a document's history or in usage: signed up, signed in,
-- finished setup, opened the app, saved prices, linked WhatsApp, wrote to support, talked to Loro.
create table if not exists activity_events (
  id bigserial primary key,
  account_id uuid not null references accounts(id) on delete cascade,
  user_id uuid references users(id) on delete set null,
  kind text not null check (char_length(kind) between 1 and 40),
  platform text not null check (platform in ('ios','android','web','whatsapp')),
  app_version text not null default '' check (char_length(app_version) <= 40),
  detail text not null default '' check (char_length(detail) <= 200),
  -- The UTC day, so "opened the app" can be kept to one row a day per person and platform.
  day date not null default (now() at time zone 'utc')::date,
  created_at timestamptz not null default now()
);
create index if not exists activity_events_created_idx on activity_events (created_at desc);
create index if not exists activity_events_account_idx on activity_events (account_id, created_at desc);
create index if not exists activity_events_user_idx on activity_events (user_id, created_at desc);
create unique index if not exists activity_events_open_idx on activity_events (user_id, platform, day) where kind = 'app_open';
alter table activity_events enable row level security;

-- A document's history already says when it was made, sent, opened and paid. These two say who made
-- it and from where (the iPhone app, Android, the website or WhatsApp); null on older rows.
alter table events add column if not exists platform text check (platform is null or platform in ('ios','android','web','whatsapp'));
alter table events add column if not exists user_id uuid references users(id) on delete set null;

-- ---- Send later, and automatic follow-ups (Dec 26) ----
-- A document can wait to be sent: when, and how (email, text, or WhatsApp from Loro's number).
-- One schedule per document; the job that sends it clears both.
alter table documents add column if not exists scheduled_send_at timestamptz;
alter table documents add column if not exists scheduled_channel text check (scheduled_channel is null or scheduled_channel in ('email','sms','whatsapp'));
create index if not exists documents_scheduled_idx on documents (scheduled_send_at) where scheduled_send_at is not null;
-- The owner's switch for this one document, and what Loro has already written to the client about
-- it: [{"kind":"due_soon","on":"2027-01-02"}, …], so a step is never sent twice.
alter table documents add column if not exists follow_ups_on boolean not null default true;
alter table documents add column if not exists follow_ups jsonb not null default '[]';

-- ---- Where the work is done (Dec 30) ----
-- The job address of an invoice or estimate, and of a project. It is not the client's own address
-- (customers.address): a client can have work done at more than one place. One line, as typed.
alter table documents add column if not exists job_address text not null default '' check (char_length(job_address) <= 300);
alter table projects add column if not exists address text not null default '' check (char_length(address) <= 300);
