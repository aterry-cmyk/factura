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
