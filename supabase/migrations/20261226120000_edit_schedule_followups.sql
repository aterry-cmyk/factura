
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
