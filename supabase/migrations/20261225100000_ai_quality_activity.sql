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
