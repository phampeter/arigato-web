-- Arigato pilot: borrower requests and guarantor vouches.
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.

create table if not exists public.requests (
  id uuid primary key default gen_random_uuid(),
  code text unique not null default substr(replace(gen_random_uuid()::text,'-',''),1,8),
  borrower_id uuid not null default auth.uid() references auth.users(id),
  borrower_first_name text not null check (char_length(borrower_first_name) between 1 and 40),
  amount int not null check (amount in (1000,2000,3000,5000)),
  purpose text not null check (purpose in ('medical','school','bills','family','other')),
  gcash_number text not null check (gcash_number ~ '^09[0-9]{9}$'),
  gcash_name text not null check (char_length(gcash_name) between 2 and 80),
  guarantor_first_name text not null check (char_length(guarantor_first_name) between 1 and 40),
  guarantor_country text not null default 'SG' check (guarantor_country in ('SG')),
  consent_at timestamptz not null default now(),
  status text not null default 'waiting' check (status in ('waiting','vouched','declined','expired','approved','sent','repaid','cancelled')),
  guarantor_id uuid references auth.users(id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '72 hours'
);

alter table public.requests enable row level security;

-- Borrowers create and see only their own requests. Nobody updates through the API except via the functions below.
create policy "borrower inserts own" on public.requests for insert to authenticated with check (borrower_id = auth.uid());
create policy "borrower reads own"   on public.requests for select to authenticated using (borrower_id = auth.uid() or guarantor_id = auth.uid());

-- One open request per borrower.
create unique index if not exists one_open_request on public.requests(borrower_id) where status = 'waiting';

-- What a guarantor may see before signing in: first names, amount, purpose, status. Nothing else.
create or replace function public.request_preview(p_code text)
returns table(borrower_first_name text, amount int, purpose text, guarantor_first_name text, status text, expired boolean)
language sql security definer set search_path = public as $$
  select r.borrower_first_name, r.amount, r.purpose, r.guarantor_first_name,
         r.status, (r.status = 'waiting' and r.expires_at < now())
  from public.requests r where r.code = p_code;
$$;
grant execute on function public.request_preview(text) to anon, authenticated;

-- The guarantor's one tap. Signed in, not the borrower, request still open, at most 3 active vouches.
create or replace function public.decide(p_code text, p_vouch boolean)
returns text language plpgsql security definer set search_path = public as $$
declare r public.requests; active int;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  select * into r from public.requests where code = p_code for update;
  if not found then raise exception 'not_found'; end if;
  if r.borrower_id = auth.uid() then raise exception 'same_person'; end if;
  if r.status <> 'waiting' then return r.status; end if;
  if r.expires_at < now() then update public.requests set status='expired' where id=r.id; return 'expired'; end if;
  if p_vouch then
    select count(*) into active from public.requests
      where guarantor_id = auth.uid() and status in ('vouched','approved','sent');
    if active >= 3 then raise exception 'too_many_active'; end if;
  end if;
  update public.requests
     set status = case when p_vouch then 'vouched' else 'declined' end,
         guarantor_id = auth.uid(), decided_at = now()
   where id = r.id;
  return case when p_vouch then 'vouched' else 'declined' end;
end $$;
grant execute on function public.decide(text, boolean) to authenticated;
