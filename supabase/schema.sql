-- Arigato pilot: borrower requests, guarantor vouches, borrower accepts.
-- Run in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.

create table if not exists public.requests (
  id uuid primary key default gen_random_uuid(),
  code text unique not null default substr(replace(gen_random_uuid()::text,'-',''),1,8),
  borrower_id uuid not null default auth.uid() references auth.users(id),
  borrower_first_name text not null check (char_length(borrower_first_name) between 1 and 40),
  borrower_signin_name text,                     -- full name from the sign-in provider, copied by the server
  amount int not null check (amount in (1000,2000,3000,5000)),
  fee int not null,                              -- set by the server (pilot: flat 10% of amount)
  total_due int not null,                        -- amount + fee, set by the server
  purpose text not null check (purpose in ('medical','school','bills','family','other')),
  consent_at timestamptz not null default now(), -- borrower ticked "this is a loan I pay back"
  status text not null default 'waiting' check (status in ('waiting','vouched','declined','expired','accepted','approved','sent','repaid','cancelled')),
  guarantor_id uuid references auth.users(id),
  guarantor_first_name text check (guarantor_first_name is null or char_length(guarantor_first_name) between 1 and 40),
  guarantor_country text not null default 'SG' check (guarantor_country in ('SG')),
  guarantor_consent_text text,                   -- the exact sentence the guarantor agreed to, in the language shown
  decided_at timestamptz,
  gcash_number text check (gcash_number is null or gcash_number ~ '^09[0-9]{9}$'),
  gcash_name text check (gcash_name is null or char_length(gcash_name) between 2 and 80),
  accepted_at timestamptz,
  auto_check text check (auto_check is null or auto_check in ('clean','review')),
  auto_check_notes text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '72 hours'
);

-- The server, not the browser, sets the price and every field the team relies on.
create or replace function public.requests_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare meta jsonb; signin text;
begin
  -- Only the service role (the team's tools) may insert on someone's behalf; everyone else inserts as themselves.
  if auth.uid() is not null then new.borrower_id := auth.uid(); end if;

  new.fee       := round(new.amount * 0.10);     -- pilot price: flat 10%. Keep in step with FEE_RATE in flow.js.
  new.total_due := new.amount + new.fee;

  new.status := 'waiting';
  new.consent_at := now();
  new.created_at := now();
  new.expires_at := now() + interval '72 hours';
  new.guarantor_id := null; new.guarantor_first_name := null; new.guarantor_consent_text := null; new.decided_at := null;
  new.gcash_number := null; new.gcash_name := null; new.accepted_at := null;
  new.auto_check := null; new.auto_check_notes := null;

  -- Prefer the name from Facebook / Google over anything typed.
  select u.raw_user_meta_data into meta from auth.users u where u.id = new.borrower_id;
  signin := nullif(btrim(coalesce(meta->>'full_name', meta->>'name', '')), '');
  new.borrower_signin_name := signin;
  if signin is not null then new.borrower_first_name := left(split_part(signin, ' ', 1), 40); end if;

  -- A request nobody answered in 3 days no longer blocks a new one.
  update public.requests set status = 'expired'
   where borrower_id = new.borrower_id and status = 'waiting' and expires_at < now();
  return new;
end $$;

drop trigger if exists requests_before_insert on public.requests;
create trigger requests_before_insert before insert on public.requests
  for each row execute function public.requests_before_insert();

alter table public.requests enable row level security;

-- People see only their own rows (as borrower or as guarantor), and only the columns below.
-- Nobody updates or deletes through the API; changes go through decide() and accept().
drop policy if exists "borrower inserts own" on public.requests;
drop policy if exists "borrower reads own" on public.requests;
create policy "borrower inserts own" on public.requests for insert to authenticated with check (borrower_id = auth.uid());
create policy "borrower reads own"   on public.requests for select to authenticated using (borrower_id = auth.uid() or guarantor_id = auth.uid());

revoke all on public.requests from anon, authenticated;
grant insert (borrower_first_name, amount, purpose) on public.requests to authenticated;
grant select (id, code, borrower_id, borrower_first_name, amount, fee, total_due, purpose, guarantor_id, guarantor_first_name,
              status, created_at, expires_at, decided_at, accepted_at) on public.requests to authenticated;

-- One request in progress per borrower (until the money is sent).
drop index if exists public.one_open_request;
create unique index one_open_request on public.requests(borrower_id) where status in ('waiting','vouched','accepted','approved');
create index if not exists requests_gcash_number on public.requests(gcash_number);
create index if not exists requests_guarantor on public.requests(guarantor_id);

-- What a guarantor may see before signing in: first names, amount, price, purpose, status. Nothing else.
drop function if exists public.request_preview(text);
create function public.request_preview(p_code text)
returns table(borrower_first_name text, amount int, fee int, total_due int, purpose text, guarantor_first_name text, status text, expired boolean)
language sql stable security definer set search_path = public as $$
  select r.borrower_first_name, r.amount, r.fee, r.total_due, r.purpose, r.guarantor_first_name,
         r.status, (r.status = 'waiting' and r.expires_at < now())
  from public.requests r where r.code = p_code;
$$;
revoke all on function public.request_preview(text) from public;
grant execute on function public.request_preview(text) to anon, authenticated;

-- The guarantor's one tap. Signed in, not the borrower, request still open, at most 3 active vouches.
-- Saves who decided, when, their sign-in first name, and the exact sentence they agreed to.
drop function if exists public.decide(text, boolean);
create or replace function public.decide(p_code text, p_vouch boolean, p_name text, p_consent_text text)
returns text language plpgsql security definer set search_path = public as $$
declare r public.requests; active int; meta jsonb; nm text;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  select * into r from public.requests where code = p_code for update;
  if not found then raise exception 'not_found'; end if;
  if r.borrower_id = auth.uid() then raise exception 'same_person'; end if;
  if r.status <> 'waiting' then return r.status; end if;
  if r.expires_at < now() then update public.requests set status='expired' where id=r.id; return 'expired'; end if;
  if p_vouch then
    if p_consent_text is null or char_length(btrim(p_consent_text)) not between 20 and 600 then raise exception 'consent_required'; end if;
    select count(*) into active from public.requests
      where guarantor_id = auth.uid() and status in ('vouched','accepted','approved','sent');
    if active >= 3 then raise exception 'too_many_active'; end if;
  end if;
  select u.raw_user_meta_data into meta from auth.users u where u.id = auth.uid();
  nm := nullif(left(split_part(btrim(coalesce(meta->>'full_name', meta->>'name', p_name, '')), ' ', 1), 40), '');
  update public.requests
     set status = case when p_vouch then 'vouched' else 'declined' end,
         guarantor_id = auth.uid(), guarantor_first_name = nm, decided_at = now(),
         guarantor_consent_text = case when p_vouch then btrim(p_consent_text) end
   where id = r.id;
  return case when p_vouch then 'vouched' else 'declined' end;
end $$;
revoke all on function public.decide(text, boolean, text, text) from public;
grant execute on function public.decide(text, boolean, text, text) to authenticated;

-- Letters and digits only, lower case: 'Ana  M. Santos' -> 'anamsantos'.
create or replace function public.name_key(t text) returns text
language sql immutable as $$ select regexp_replace(lower(coalesce(t,'')), '[^a-z0-9]', '', 'g') $$;

-- The borrower's yes, after the guarantor's yes. Saves where to send the money and runs the automatic checks.
-- auto_check = 'review' means a person should look before sending; 'clean' means nothing was flagged.
create or replace function public.accept(p_gcash_number text, p_gcash_name text)
returns text language plpgsql security definer set search_path = public as $$
declare r public.requests; g text; a text; b text; notes text[] := '{}';
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  select * into r from public.requests
   where borrower_id = auth.uid() and status = 'vouched' order by created_at desc limit 1 for update;
  if not found then raise exception 'nothing_to_accept'; end if;
  if p_gcash_number is null or p_gcash_number !~ '^09[0-9]{9}$' then raise exception 'bad_gcash_number'; end if;
  p_gcash_name := btrim(regexp_replace(coalesce(p_gcash_name,''), '\s+', ' ', 'g'));
  if char_length(p_gcash_name) not between 2 and 80 then raise exception 'bad_gcash_name'; end if;

  -- 1. GCash name loosely matches the sign-in name (either contains the other, ignoring case, spaces and punctuation).
  g := public.name_key(p_gcash_name);
  a := public.name_key(r.borrower_signin_name);
  b := public.name_key(r.borrower_first_name);
  if not ( (a <> '' and (position(a in g) > 0 or position(g in a) > 0))
        or (b <> '' and (position(b in g) > 0 or position(g in b) > 0)) ) then
    notes := array_append(notes, 'GCash name does not match the sign-in name');
  end if;
  -- 2. Same GCash number on another borrower's request.
  if exists (select 1 from public.requests o where o.gcash_number = p_gcash_number and o.borrower_id <> r.borrower_id) then
    notes := array_append(notes, 'GCash number is on another borrower''s request');
  end if;
  -- 3. Borrower already has a request accepted or sent.
  if exists (select 1 from public.requests o where o.borrower_id = r.borrower_id and o.id <> r.id and o.status in ('accepted','sent')) then
    notes := array_append(notes, 'Borrower has another request accepted or sent');
  end if;
  -- 4. Borrower and guarantor are the same account.
  if r.guarantor_id is null or r.guarantor_id = r.borrower_id then
    notes := array_append(notes, 'Borrower and guarantor are the same account');
  end if;

  update public.requests
     set status = 'accepted', accepted_at = now(),
         gcash_number = p_gcash_number, gcash_name = p_gcash_name,
         auto_check = case when cardinality(notes) = 0 then 'clean' else 'review' end,
         auto_check_notes = nullif(array_to_string(notes, '; '), '')
   where id = r.id;
  return 'accepted';
end $$;
revoke all on function public.accept(text, text) from public;
grant execute on function public.accept(text, text) to authenticated;
