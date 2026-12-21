
-- Dec 15: the plans are Loro Invoicing and Loro CRM (Pro becomes Loro Invoicing), and an owner can
-- invite their team: a 'team' link carries the account it joins.
alter table accounts drop constraint if exists accounts_plan_check;
update accounts set plan = 'invoicing' where plan = 'pro';
alter table accounts add constraint accounts_plan_check check (plan in ('trial','invoicing','crm','comped'));
alter table auth_tokens add column if not exists account_id uuid references accounts(id) on delete cascade;
alter table auth_tokens drop constraint if exists auth_tokens_purpose_check;
alter table auth_tokens add constraint auth_tokens_purpose_check check (purpose in ('reset','invite','team'));
