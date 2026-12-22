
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
