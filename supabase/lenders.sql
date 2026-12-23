-- Arigato lenders (debt investors): login + dashboard. Run once in Supabase SQL Editor, after schema.sql.
-- A lender sees only their own row and payments, matched by the email they sign in with,
-- plus pooled totals for the whole loan book. No borrower names or per-loan rows are exposed.

create table if not exists public.lenders (
  id uuid primary key default gen_random_uuid(),
  email text unique not null check (email = lower(email)),
  name text not null,
  principal numeric(12,2) not null check (principal > 0),
  currency text not null default 'USD' check (currency in ('USD','SGD','PHP')),
  monthly_rate numeric(6,4) not null default 0.03 check (monthly_rate >= 0 and monthly_rate < 1),
  start_date date not null,
  created_at timestamptz not null default now()
);
create table if not exists public.lender_payments (
  id uuid primary key default gen_random_uuid(),
  lender_id uuid not null references public.lenders(id) on delete cascade,
  paid_on date not null,
  amount numeric(12,2) not null check (amount > 0),
  note text,
  created_at timestamptz not null default now()
);
alter table public.lenders enable row level security;
alter table public.lender_payments enable row level security;

drop policy if exists "lender reads own" on public.lenders;
create policy "lender reads own" on public.lenders for select to authenticated
  using (email = lower(auth.jwt() ->> 'email'));
drop policy if exists "lender reads own payments" on public.lender_payments;
create policy "lender reads own payments" on public.lender_payments for select to authenticated
  using (exists (select 1 from public.lenders l where l.id = lender_id and l.email = lower(auth.jwt() ->> 'email')));
-- Newer Supabase projects don't grant table access to signed-in users automatically; without this the dashboard says "not on our investor list".
grant select on public.lenders, public.lender_payments to authenticated;
revoke truncate on public.lenders, public.lender_payments from anon, authenticated;
-- No insert/update/delete policies: only the team (Table Editor / service role) writes these tables.

-- Pooled totals for the loan book. Only lenders may call it.
create or replace function public.pool_stats()
returns table(loans_funded bigint, families bigint, lent bigint, repaid bigint)
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.lenders where email = lower(auth.jwt() ->> 'email')) then
    raise exception 'not_a_lender';
  end if;
  return query
    select count(*) filter (where r.status in ('sent','repaid')),
           count(distinct r.borrower_id) filter (where r.status in ('sent','repaid')),
           coalesce(sum(r.amount) filter (where r.status in ('sent','repaid')), 0)::bigint,
           coalesce(sum(r.total_due) filter (where r.status = 'repaid'), 0)::bigint
    from public.requests r;
end $$;
revoke all on function public.pool_stats() from public;
grant execute on function public.pool_stats() to authenticated;

-- To add a lender (Table Editor works too):
-- insert into public.lenders (email, name, principal, currency, monthly_rate, start_date)
--   values ('investor@example.com', 'Sam', 10000, 'USD', 0.03, '2026-12-01');
-- To record an interest payment:
-- insert into public.lender_payments (lender_id, paid_on, amount, note)
--   select id, '2027-01-01', 300, 'December interest' from public.lenders where email = 'investor@example.com';

-- ---------- 22 Dec 2026: simpler lender view (deployed, interest, principal due) ----------
-- Run this part once if the tables above already exist.
alter table public.lenders add column if not exists term_months int not null default 12 check (term_months between 1 and 60);

-- One row per loan the team has funded, copied from the team's loan ledger. No names, amounts or status:
-- family_ref is an opaque id (the same family always gets the same one).
create table if not exists public.ledger_loans (
  id uuid primary key default gen_random_uuid(),
  funded_on date not null,
  family_ref text not null,
  created_at timestamptz not null default now()
);
alter table public.ledger_loans enable row level security;
revoke all on public.ledger_loans from anon, authenticated;
-- No policies: only the team (Table Editor / service role) reads or writes it. Lenders get counts through lender_impact().

-- "You helped N families": loans funded since this lender's money came in.
create or replace function public.lender_impact()
returns table(families bigint, loans_funded bigint)
language plpgsql security definer set search_path = public as $$
declare d date;
begin
  select l.start_date into d from public.lenders l where l.email = lower(auth.jwt() ->> 'email') limit 1;
  if d is null then raise exception 'not_a_lender'; end if;
  return query select count(distinct x.family_ref), count(*) from public.ledger_loans x where x.funded_on >= d;
end $$;
revoke all on function public.lender_impact() from public, anon;
grant execute on function public.lender_impact() to authenticated;
drop function if exists public.pool_stats();
