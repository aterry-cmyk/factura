
-- ---- Where the work is done (Dec 30) ----
-- The job address of an invoice or estimate, and of a project. It is not the client's own address
-- (customers.address): a client can have work done at more than one place. One line, as typed.
alter table documents add column if not exists job_address text not null default '' check (char_length(job_address) <= 300);
alter table projects add column if not exists address text not null default '' check (char_length(address) <= 300);
