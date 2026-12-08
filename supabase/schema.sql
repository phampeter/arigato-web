-- Arigato pilot: borrower requests and guarantor vouches.
-- Run in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run again.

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
drop policy if exists "borrower inserts own" on public.requests;
create policy "borrower inserts own" on public.requests for insert to authenticated with check (borrower_id = auth.uid());
drop policy if exists "borrower reads own" on public.requests;
create policy "borrower reads own"     on public.requests for select to authenticated using (borrower_id = auth.uid() or guarantor_id = auth.uid());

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


-- =====================================================================
-- Family credit line (pilot). The OFW sets up a line first; family draws later.
-- See SPEC.credit-line.md. Everything below is safe to run after the part above, and again.
-- Writes happen only through the security-definer functions; tables have read-only policies.
-- Ops (Joy's team, service role) moves draws to sent / repaid / late and verifies OFWs.
-- =====================================================================

-- The exact words people agree to, kept so every consent row points at the text it saw.
create table if not exists public.consent_texts (
  version text primary key,
  who text not null check (who in ('ofw','member','draw')),
  en text not null,
  fil text not null
);
insert into public.consent_texts(version, who, en, fil) values
 ('ofw-2026-12', 'ofw',
  'I am setting aside a credit line for this family member. They can borrow up to the limit I set, without asking me each time, until I pause or end it. If they can''t pay back what they borrowed, Arigato will ask me to cover what''s due. I can lower, pause or end this at any time in the app; that stops new loans but not ones already sent.',
  'Naglalaan ako ng credit line para sa kapamilyang ito. Puwede silang humiram hanggang sa limit na itinakda ko, nang hindi na ako tinatanong tuwing hihiram, hanggang i-pause o tapusin ko ito. Kapag hindi nila mabayaran ang hiniram nila, hihingan ako ng Arigato na bayaran ang utang. Puwede kong ibaba, i-pause o tapusin ito anumang oras sa app; ititigil nito ang mga bagong loan pero hindi ang mga naipadala na.'),
 ('member-2026-12', 'member',
  'Each time I borrow, it is a loan I pay back. My relative will be told about every loan I take.',
  'Tuwing hihiram ako, utang ito na babayaran ko. Sasabihan ang kamag-anak ko sa bawat loan na kukunin ko.'),
 ('draw-2026-12', 'draw',
  'I understand this is a loan I pay back by the due date.',
  'Naiintindihan kong utang ito na babayaran ko bago ang due date.')
on conflict (version) do nothing;

-- One row per OFW. Ops sets verified_at after checking they really work in Singapore.
create table if not exists public.ofw_profiles (
  user_id uuid primary key references auth.users(id),
  first_name text not null check (char_length(first_name) between 1 and 40),
  country text not null default 'SG' check (country in ('SG')),
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

-- One row per (OFW, family member). The invite code is the link the OFW shares.
create table if not exists public.credit_lines (
  id uuid primary key default gen_random_uuid(),
  code text unique not null default substr(replace(gen_random_uuid()::text,'-',''),1,10),
  owner_id uuid not null references auth.users(id),
  owner_first_name text not null check (char_length(owner_first_name) between 1 and 40),
  member_first_name text not null check (char_length(member_first_name) between 1 and 40),
  cap int not null check (cap in (1000,2000,3000,5000)),
  confirm_above int not null default 2000 check (confirm_above in (0,1000,2000,3000,5000)),
  status text not null default 'invited' check (status in ('invited','active','paused','revoked')),
  owner_consent_version text not null references public.consent_texts(version),
  owner_consent_at timestamptz not null default now(),
  member_id uuid references auth.users(id),
  member_gcash_name text,            -- shown to the OFW so they can spot a wrong person
  invite_expires_at timestamptz not null default now() + interval '14 days',
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists credit_lines_owner on public.credit_lines(owner_id);
create index if not exists credit_lines_member on public.credit_lines(member_id);

-- The member's side of the link: payout wallet and tier. Only the member reads it.
create table if not exists public.line_members (
  line_id uuid primary key references public.credit_lines(id),
  member_id uuid not null references auth.users(id),
  gcash_number text not null check (gcash_number ~ '^09[0-9]{9}$'),
  gcash_name text not null check (char_length(gcash_name) between 2 and 80),
  tier int not null default 1 check (tier between 0 and 5),
  consent_version text not null references public.consent_texts(version),
  accepted_at timestamptz not null default now()
);

-- Fee per amount. Empty until the team sets prices; when empty the member is messaged the total before money is sent.
create table if not exists public.fee_schedule (
  amount int primary key check (amount in (1000,2000,3000,5000)),
  fee int not null check (fee >= 0)
);

create table if not exists public.draws (
  id uuid primary key default gen_random_uuid(),
  line_id uuid not null references public.credit_lines(id),
  member_id uuid not null references auth.users(id),
  owner_id uuid not null references auth.users(id),
  amount int not null check (amount in (1000,2000,3000,5000)),
  purpose text not null check (purpose in ('medical','school','bills','family','other')),
  fee int,                            -- null = total not set yet; ops messages it before sending
  total int,
  consent_version text not null references public.consent_texts(version),
  consent_at timestamptz not null default now(),
  status text not null check (status in ('needs_ok','queued','sent','repaid','late','declined','expired','cancelled')),
  ok_expires_at timestamptz,          -- for needs_ok: the OFW has 24 hours to tap
  owner_ok_at timestamptz,
  sent_at timestamptz,
  due_at timestamptz,
  repaid_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists draws_line on public.draws(line_id);
create index if not exists draws_owner on public.draws(owner_id);
-- One open draw per line.
create unique index if not exists one_open_draw on public.draws(line_id) where status in ('needs_ok','queued','sent','late');

-- Outbox for the bot / ops: every message the OFW or member must get. Nobody reads it through the API.
create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  recipient uuid not null references auth.users(id),
  kind text not null,
  line_id uuid,
  draw_id uuid,
  payload jsonb not null default '{}',
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

alter table public.consent_texts enable row level security;
alter table public.ofw_profiles  enable row level security;
alter table public.credit_lines  enable row level security;
alter table public.line_members  enable row level security;
alter table public.fee_schedule  enable row level security;
alter table public.draws         enable row level security;
alter table public.notifications enable row level security;

drop policy if exists "consent texts are public" on public.consent_texts;
create policy "consent texts are public" on public.consent_texts for select to anon, authenticated using (true);
drop policy if exists "fees are public" on public.fee_schedule;
create policy "fees are public" on public.fee_schedule for select to anon, authenticated using (true);
drop policy if exists "ofw reads own profile" on public.ofw_profiles;
create policy "ofw reads own profile" on public.ofw_profiles for select to authenticated using (user_id = auth.uid());
drop policy if exists "owner or member reads line" on public.credit_lines;
create policy "owner or member reads line" on public.credit_lines for select to authenticated using (owner_id = auth.uid() or member_id = auth.uid());
drop policy if exists "member reads own link" on public.line_members;
create policy "member reads own link" on public.line_members for select to authenticated using (member_id = auth.uid());
drop policy if exists "owner or member reads draws" on public.draws;
create policy "owner or member reads draws" on public.draws for select to authenticated using (owner_id = auth.uid() or member_id = auth.uid());
-- notifications: no policy on purpose (service role only).

-- How many different people this person backs right now: vouched requests not yet repaid + open draws on their lines.
create or replace function public.backing_count(p_owner uuid, p_except uuid default null)
returns int language sql stable security definer set search_path = public as $$
  select count(distinct who)::int from (
    select borrower_id as who from public.requests where guarantor_id = p_owner and status in ('vouched','approved','sent')
    union
    select member_id from public.draws where owner_id = p_owner and status in ('needs_ok','queued','sent','late')
  ) x where p_except is null or who <> p_except;
$$;
revoke execute on function public.backing_count(uuid, uuid) from public, anon, authenticated;

-- The vouch tap now counts credit-line draws too, so the 3-person limit holds across both flows. Same inputs and outputs as before.
create or replace function public.decide(p_code text, p_vouch boolean)
returns text language plpgsql security definer set search_path = public as $$
declare r public.requests;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  select * into r from public.requests where code = p_code for update;
  if not found then raise exception 'not_found'; end if;
  if r.borrower_id = auth.uid() then raise exception 'same_person'; end if;
  if r.status <> 'waiting' then return r.status; end if;
  if r.expires_at < now() then update public.requests set status='expired' where id=r.id; return 'expired'; end if;
  if p_vouch and public.backing_count(auth.uid(), r.borrower_id) >= 3 then raise exception 'too_many_active'; end if;
  update public.requests
     set status = case when p_vouch then 'vouched' else 'declined' end,
         guarantor_id = auth.uid(), decided_at = now()
   where id = r.id;
  return case when p_vouch then 'vouched' else 'declined' end;
end $$;
grant execute on function public.decide(text, boolean) to authenticated;

-- OFW: create up to 3 lines in one go. p_members = [{"first_name":"Mama","cap":5000}, ...]
create or replace function public.create_lines(p_owner_first_name text, p_members jsonb, p_consent boolean, p_confirm_above int default 2000)
returns setof public.credit_lines language plpgsql security definer set search_path = public as $$
declare m jsonb; live int; n int;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  if not coalesce(p_consent, false) then raise exception 'consent_required'; end if;
  n := coalesce(jsonb_array_length(p_members), 0);
  if n < 1 then raise exception 'no_members'; end if;
  select count(*) into live from public.credit_lines where owner_id = auth.uid() and status <> 'revoked';
  if live + n > 3 then raise exception 'max_three'; end if;
  insert into public.ofw_profiles(user_id, first_name) values (auth.uid(), trim(p_owner_first_name))
    on conflict (user_id) do update set first_name = excluded.first_name;
  for m in select * from jsonb_array_elements(p_members) loop
    return query insert into public.credit_lines(owner_id, owner_first_name, member_first_name, cap, confirm_above, owner_consent_version)
      values (auth.uid(), trim(p_owner_first_name), trim(m->>'first_name'), (m->>'cap')::int, p_confirm_above, 'ofw-2026-12')
      returning *;
  end loop;
end $$;
grant execute on function public.create_lines(text, jsonb, boolean, int) to authenticated;

-- What the invite link shows before sign-in: first names, limit, state. Nothing else.
create or replace function public.line_preview(p_code text)
returns table(owner_first_name text, member_first_name text, cap int, status text, expired boolean)
language sql stable security definer set search_path = public as $$
  select l.owner_first_name, l.member_first_name, l.cap, l.status,
         (l.status = 'invited' and l.invite_expires_at < now())
  from public.credit_lines l where l.code = p_code;
$$;
grant execute on function public.line_preview(text) to anon, authenticated;

-- Family member accepts the invite and links GCash.
create or replace function public.accept_line(p_code text, p_gcash_number text, p_gcash_name text, p_consent boolean)
returns public.credit_lines language plpgsql security definer set search_path = public as $$
declare l public.credit_lines;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  if not coalesce(p_consent, false) then raise exception 'consent_required'; end if;
  select * into l from public.credit_lines where code = p_code for update;
  if not found then raise exception 'not_found'; end if;
  if l.owner_id = auth.uid() then raise exception 'same_person'; end if;
  if l.member_id = auth.uid() then return l; end if;
  if l.status <> 'invited' then raise exception 'already_used'; end if;
  if l.invite_expires_at < now() then raise exception 'expired'; end if;
  if exists (select 1 from public.credit_lines where member_id = auth.uid() and status <> 'revoked') then raise exception 'has_line'; end if;
  if exists (select 1 from public.line_members lm join public.credit_lines c on c.id = lm.line_id
             where lm.gcash_number = p_gcash_number and c.status <> 'revoked') then raise exception 'gcash_in_use'; end if;
  insert into public.line_members(line_id, member_id, gcash_number, gcash_name, consent_version)
    values (l.id, auth.uid(), p_gcash_number, trim(p_gcash_name), 'member-2026-12');
  update public.credit_lines set member_id = auth.uid(), member_gcash_name = trim(p_gcash_name),
         status = 'active', accepted_at = now() where id = l.id returning * into l;
  insert into public.notifications(recipient, kind, line_id, payload)
    values (l.owner_id, 'line_accepted', l.id, jsonb_build_object('member', l.member_first_name, 'gcash_name', l.member_gcash_name, 'cap', l.cap));
  return l;
end $$;
grant execute on function public.accept_line(text, text, text, boolean) to authenticated;

-- Member draws. All limits are checked here, not in the browser.
create or replace function public.draw(p_line uuid, p_amount int, p_purpose text, p_consent boolean)
returns public.draws language plpgsql security definer set search_path = public as $$
declare l public.credit_lines; lm public.line_members; d public.draws; f int; tier_max int;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  if not coalesce(p_consent, false) then raise exception 'consent_required'; end if;
  select * into l from public.credit_lines where id = p_line for update;
  if not found or l.member_id is distinct from auth.uid() then raise exception 'not_found'; end if;
  if l.owner_id = auth.uid() then raise exception 'same_person'; end if;
  if l.status <> 'active' then raise exception 'line_not_active'; end if;
  if l.owner_consent_at < now() - interval '180 days' then raise exception 'consent_stale'; end if;
  if not exists (select 1 from public.ofw_profiles where user_id = l.owner_id and verified_at is not null) then raise exception 'owner_unverified'; end if;
  update public.draws set status = 'expired' where line_id = l.id and status = 'needs_ok' and ok_expires_at < now();
  if exists (select 1 from public.draws where line_id = l.id and status in ('needs_ok','queued','sent','late')) then raise exception 'open_draw'; end if;
  select * into lm from public.line_members where line_id = l.id;
  tier_max := case lm.tier when 0 then 0 else 5000 end;   -- tiers above 1 are not priced yet
  if p_amount > least(l.cap, tier_max) then raise exception 'over_cap'; end if;
  if public.backing_count(l.owner_id, auth.uid()) >= 3 then raise exception 'owner_at_limit'; end if;
  select fee into f from public.fee_schedule where amount = p_amount;
  insert into public.draws(line_id, member_id, owner_id, amount, purpose, fee, total, consent_version, status, ok_expires_at)
    values (l.id, auth.uid(), l.owner_id, p_amount, p_purpose, f, case when f is null then null else p_amount + f end, 'draw-2026-12',
            case when p_amount > l.confirm_above then 'needs_ok' else 'queued' end,
            case when p_amount > l.confirm_above then now() + interval '24 hours' end)
    returning * into d;
  insert into public.notifications(recipient, kind, line_id, draw_id, payload)
    values (l.owner_id, case when d.status = 'needs_ok' then 'draw_needs_ok' else 'draw_requested' end, l.id, d.id,
            jsonb_build_object('member', l.member_first_name, 'amount', d.amount, 'purpose', d.purpose));
  return d;
end $$;
grant execute on function public.draw(uuid, int, text, boolean) to authenticated;

-- OFW's one tap on a draw above their confirm-above amount.
create or replace function public.confirm_draw(p_draw uuid, p_ok boolean)
returns text language plpgsql security definer set search_path = public as $$
declare d public.draws;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  select * into d from public.draws where id = p_draw for update;
  if not found or d.owner_id <> auth.uid() then raise exception 'not_found'; end if;
  if d.status <> 'needs_ok' then return d.status; end if;
  if d.ok_expires_at < now() then update public.draws set status = 'expired' where id = d.id; return 'expired'; end if;
  update public.draws set status = case when p_ok then 'queued' else 'declined' end, owner_ok_at = now() where id = d.id;
  insert into public.notifications(recipient, kind, line_id, draw_id)
    values (d.member_id, case when p_ok then 'draw_ok' else 'draw_declined' end, d.line_id, d.id);
  return case when p_ok then 'queued' else 'declined' end;
end $$;
grant execute on function public.confirm_draw(uuid, boolean) to authenticated;

-- OFW: pause, resume or end a line. Ending never cancels a loan already sent.
create or replace function public.set_line(p_line uuid, p_action text)
returns text language plpgsql security definer set search_path = public as $$
declare l public.credit_lines; s text;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  select * into l from public.credit_lines where id = p_line for update;
  if not found or l.owner_id <> auth.uid() then raise exception 'not_found'; end if;
  if l.status = 'revoked' then return 'revoked'; end if;
  s := case p_action
         when 'pause'  then 'paused'
         when 'resume' then case when l.member_id is null then 'invited' else 'active' end
         when 'revoke' then 'revoked'
       end;
  if s is null then raise exception 'bad_action'; end if;
  update public.credit_lines set status = s, revoked_at = case when s = 'revoked' then now() end where id = l.id;
  -- A draw still waiting for the OFW's tap is dropped; queued ones stop unless already sent.
  if s in ('paused','revoked') then
    update public.draws set status = 'cancelled' where line_id = l.id and status in ('needs_ok','queued');
  end if;
  if l.member_id is not null then
    insert into public.notifications(recipient, kind, line_id) values (l.member_id, 'line_' || s, l.id);
  end if;
  return s;
end $$;
grant execute on function public.set_line(uuid, text) to authenticated;

-- OFW: change the limit or the confirm-above amount. Raising the limit needs consent again; any change re-records it.
create or replace function public.edit_line(p_line uuid, p_cap int, p_confirm_above int, p_consent boolean)
returns public.credit_lines language plpgsql security definer set search_path = public as $$
declare l public.credit_lines;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  select * into l from public.credit_lines where id = p_line for update;
  if not found or l.owner_id <> auth.uid() then raise exception 'not_found'; end if;
  if l.status = 'revoked' then raise exception 'line_not_active'; end if;
  if p_cap > l.cap and not coalesce(p_consent, false) then raise exception 'consent_required'; end if;
  update public.credit_lines set cap = p_cap, confirm_above = p_confirm_above,
         owner_consent_at = case when coalesce(p_consent, false) then now() else owner_consent_at end,
         owner_consent_version = 'ofw-2026-12'
   where id = l.id returning * into l;
  return l;
end $$;
grant execute on function public.edit_line(uuid, int, int, boolean) to authenticated;

-- OFW: re-confirm standing consent (asked every 180 days; the line stops lending without it).
create or replace function public.reconfirm_line(p_line uuid)
returns public.credit_lines language plpgsql security definer set search_path = public as $$
declare l public.credit_lines;
begin
  update public.credit_lines set owner_consent_at = now(), owner_consent_version = 'ofw-2026-12'
   where id = p_line and owner_id = auth.uid() and status <> 'revoked' returning * into l;
  if not found then raise exception 'not_found'; end if;
  return l;
end $$;
grant execute on function public.reconfirm_line(uuid) to authenticated;

-- Ops only (service role, from the SQL editor or the bot): money moves and verification.
create or replace function public.ops_draw_status(p_draw uuid, p_status text)
returns public.draws language plpgsql security definer set search_path = public as $$
declare d public.draws;
begin
  if p_status not in ('sent','repaid','late','cancelled') then raise exception 'bad_status'; end if;
  update public.draws set status = p_status,
         sent_at  = case when p_status = 'sent' then now() else sent_at end,
         due_at   = case when p_status = 'sent' then now() + interval '30 days' else due_at end,
         repaid_at = case when p_status = 'repaid' then now() else repaid_at end
   where id = p_draw returning * into d;
  if not found then raise exception 'not_found'; end if;
  if p_status = 'late' then
    update public.line_members set tier = greatest(tier - 1, 0) where line_id = d.line_id;  -- a late repayment drops a tier
  end if;
  insert into public.notifications(recipient, kind, line_id, draw_id) values
    (d.owner_id, 'draw_' || p_status, d.line_id, d.id), (d.member_id, 'draw_' || p_status, d.line_id, d.id);
  return d;
end $$;
revoke execute on function public.ops_draw_status(uuid, text) from public, anon, authenticated;

create or replace function public.ops_verify_ofw(p_user uuid)
returns void language sql security definer set search_path = public as $$
  update public.ofw_profiles set verified_at = now() where user_id = p_user;
$$;
revoke execute on function public.ops_verify_ofw(uuid) from public, anon, authenticated;
