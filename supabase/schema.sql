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

-- ---------------------------------------------------------------------------
-- Cost of an approved loan. Filled in by the team (service role) when a request
-- is approved. The Messenger assistant may quote a fee or total ONLY from these
-- columns; it never makes one up.
alter table public.requests add column if not exists fee int check (fee is null or fee >= 0);
alter table public.requests add column if not exists total_due int check (total_due is null or total_due >= 0);
alter table public.requests add column if not exists due_at timestamptz;

-- ---------------------------------------------------------------------------
-- Messenger assistant (supabase/functions/messenger). Service role only:
-- RLS is on with NO policies, and anon/authenticated have no grants, so the
-- public site key can never read or write these tables.

create table if not exists public.messenger_threads (
  psid text primary key,                          -- Page-scoped ID from Messenger
  user_id uuid references auth.users(id),         -- set when the person links via the website
  handoff boolean not null default false,         -- true = AI paused, a person answers
  handoff_at timestamptz,
  last_ref text,                                  -- last m.me ?ref= seen
  disclosed_at timestamptz,                       -- last time we said "automated assistant"
  last_inbound_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.messenger_messages (
  id bigint generated always as identity primary key,
  psid text not null references public.messenger_threads(psid) on delete cascade,
  mid text unique,                                -- Meta message id, dedupes webhook retries
  role text not null check (role in ('user','assistant')),
  text text not null check (char_length(text) <= 4000),
  created_at timestamptz not null default now()
);
create index if not exists messenger_messages_psid_time on public.messenger_messages(psid, created_at desc);

-- Notifications for Joy: one row per handoff. Resolve by setting resolved_at
-- and setting messenger_threads.handoff = false for that psid.
create table if not exists public.messenger_handoffs (
  id bigint generated always as identity primary key,
  psid text not null references public.messenger_threads(psid) on delete cascade,
  reason text not null,
  last_message text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by text
);

-- One-time tokens that link a signed-in website user to their Messenger chat
-- (m.me/joinarigato?ref=link_<token>). Valid 30 minutes, single use.
create table if not exists public.messenger_link_tokens (
  token text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 minutes',
  used_at timestamptz
);

alter table public.messenger_threads     enable row level security;
alter table public.messenger_messages    enable row level security;
alter table public.messenger_handoffs    enable row level security;
alter table public.messenger_link_tokens enable row level security;
revoke all on public.messenger_threads, public.messenger_messages, public.messenger_handoffs, public.messenger_link_tokens from anon, authenticated;

-- Keep only the last 40 rows (about 20 turns) per person.
create or replace function public.messenger_prune() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.messenger_messages
   where psid = new.psid
     and id not in (select id from public.messenger_messages where psid = new.psid order by created_at desc, id desc limit 40);
  return null;
end $$;
drop trigger if exists messenger_prune on public.messenger_messages;
create trigger messenger_prune after insert on public.messenger_messages
  for each row execute function public.messenger_prune();

-- Website side: a signed-in user asks for a link token (used on the apply status page).
create or replace function public.messenger_link_token() returns text
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  t := replace(gen_random_uuid()::text, '-', '');
  insert into public.messenger_link_tokens(token, user_id) values (t, auth.uid());
  return t;
end $$;
revoke all on function public.messenger_link_token() from public, anon;
grant execute on function public.messenger_link_token() to authenticated;

-- Messenger side (service role only): use a token once and attach the user to the chat.
create or replace function public.messenger_consume_link(p_token text, p_psid text) returns uuid
language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  update public.messenger_link_tokens set used_at = now()
   where token = p_token and used_at is null and expires_at > now()
   returning user_id into u;
  if u is null then return null; end if;
  insert into public.messenger_threads(psid, user_id) values (p_psid, u)
    on conflict (psid) do update set user_id = excluded.user_id;
  return u;
end $$;
revoke all on function public.messenger_consume_link(text, text) from public, anon, authenticated;
grant execute on function public.messenger_consume_link(text, text) to service_role;
