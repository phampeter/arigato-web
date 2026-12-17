-- Arigato updates: email to borrowers, vouchers and investors.
-- Run once in Supabase SQL Editor, after schema.sql and lenders.sql. Safe to run again.
--
-- How it works: database events put a row in public.notifications (the outbox).
-- The Edge Function "notify" (supabase/functions/notify) sends queued rows through Resend every 5 minutes.
-- Nothing is sent until notify_settings.enabled = true AND the RESEND_API_KEY secret is set.
-- While test_only has emails in it, every other recipient is skipped (never sent later).

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 1. Dates the team's status changes now record (the team sets status to 'sent' / 'repaid' in Table Editor).
alter table public.requests add column if not exists sent_at timestamptz;
alter table public.requests add column if not exists due_on date;      -- sent date (Manila) + 30 days
alter table public.requests add column if not exists repaid_at timestamptz;

create or replace function public.requests_status_dates()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'sent' and new.sent_at is null then
      new.sent_at := now();
      new.due_on := (now() at time zone 'Asia/Manila')::date + 30;
    end if;
    if new.status = 'repaid' and new.repaid_at is null then new.repaid_at := now(); end if;
  end if;
  return new;
end $$;
drop trigger if exists requests_status_dates on public.requests;
create trigger requests_status_dates before update on public.requests
  for each row execute function public.requests_status_dates();

-- 2. Settings (one row). Change these in Table Editor.
create table if not exists public.notify_settings (
  id int primary key default 1 check (id = 1),
  enabled boolean not null default false,
  test_only text[] not null default '{petermpham@gmail.com}',  -- empty = send to everyone
  site_url text not null default 'https://joinarigato.com',    -- links in emails; change when goarigato.com is main
  from_email text not null default 'Arigato <hello@joinarigato.com>',
  reply_to text not null default 'hello@joinarigato.com',
  messenger_url text not null default 'https://m.me/joinarigato'
);
insert into public.notify_settings (id) values (1) on conflict (id) do nothing;

-- 3. The outbox.
create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  kind text not null,               -- see supabase/functions/notify/templates.ts
  audience text not null check (audience in ('borrower','voucher','investor')),
  to_user uuid,
  to_email text,
  request_id uuid references public.requests(id) on delete cascade,
  lender_id uuid references public.lenders(id) on delete cascade,
  payment_id uuid references public.lender_payments(id) on delete cascade,
  period text,                      -- 'YYYY-MM' for monthly statements
  dedupe text unique not null,      -- the same message is never queued twice
  status text not null default 'queued' check (status in ('queued','sent','failed','skipped','expired')),
  attempts int not null default 0,
  note text,
  provider_id text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists notifications_queued on public.notifications(created_at) where status = 'queued';

alter table public.notify_settings enable row level security;
alter table public.notifications enable row level security;
revoke all on public.notify_settings, public.notifications from anon, authenticated;
-- No policies: only the team (Table Editor) and the notify function (service role) can see these.

create or replace function public.notify_enqueue(
  p_kind text, p_audience text, p_user uuid, p_email text, p_dedupe text,
  p_request uuid default null, p_lender uuid default null, p_payment uuid default null, p_period text default null)
returns void language plpgsql security definer set search_path = public as $$
declare em text := p_email;
begin
  if em is null and p_user is not null then select u.email into em from auth.users u where u.id = p_user; end if;
  insert into public.notifications (kind, audience, to_user, to_email, request_id, lender_id, payment_id, period, dedupe, status, note)
  values (p_kind, p_audience, p_user, nullif(lower(btrim(em)), ''), p_request, p_lender, p_payment, p_period, p_dedupe,
          case when nullif(btrim(coalesce(em,'')), '') is null then 'skipped' else 'queued' end,
          case when nullif(btrim(coalesce(em,'')), '') is null then 'no email on this account' end)
  on conflict (dedupe) do nothing;
end $$;
revoke all on function public.notify_enqueue(text,text,uuid,text,text,uuid,uuid,uuid,text) from public, anon, authenticated;

-- 4. Events.
create or replace function public.requests_notify()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify_enqueue('b_requested','borrower', new.borrower_id, null, 'b_requested:'||new.id, new.id);
    return new;
  end if;
  if new.status is not distinct from old.status then return new; end if;
  if new.status = 'vouched' then
    perform public.notify_enqueue('b_vouched','borrower', new.borrower_id, null, 'b_vouched:'||new.id, new.id);
  elsif new.status = 'declined' then
    perform public.notify_enqueue('b_declined','borrower', new.borrower_id, null, 'b_declined:'||new.id, new.id);
  elsif new.status = 'sent' then
    perform public.notify_enqueue('b_sent','borrower', new.borrower_id, null, 'b_sent:'||new.id, new.id);
    if new.guarantor_id is not null then
      perform public.notify_enqueue('g_sent','voucher', new.guarantor_id, null, 'g_sent:'||new.id, new.id);
    end if;
  elsif new.status = 'repaid' then
    perform public.notify_enqueue('b_repaid','borrower', new.borrower_id, null, 'b_repaid:'||new.id, new.id);
    if new.guarantor_id is not null then
      perform public.notify_enqueue('g_repaid','voucher', new.guarantor_id, null, 'g_repaid:'||new.id, new.id);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists requests_notify_ins on public.requests;
create trigger requests_notify_ins after insert on public.requests for each row execute function public.requests_notify();
drop trigger if exists requests_notify_upd on public.requests;
create trigger requests_notify_upd after update on public.requests for each row execute function public.requests_notify();

create or replace function public.lender_payment_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare em text;
begin
  select email into em from public.lenders where id = new.lender_id;
  perform public.notify_enqueue('l_paid','investor', null, em, 'l_paid:'||new.id, null, new.lender_id, new.id);
  return new;
end $$;
drop trigger if exists lender_payment_notify on public.lender_payments;
create trigger lender_payment_notify after insert on public.lender_payments for each row execute function public.lender_payment_notify();

-- 5. Daily at 9am Manila: due-date reminders, late notices, and investor statements on the 1st.
-- Reminders go only to the borrower and their own voucher. The voucher hears about a late loan only
-- after the borrower has had a 3-day reminder, a due-day reminder and a 1-day-late reminder.
create or replace function public.notify_daily()
returns void language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'Asia/Manila')::date; r record; l record;
begin
  for r in select * from public.requests where status = 'sent' and due_on is not null loop
    if r.due_on = today + 3 then
      perform public.notify_enqueue('b_due3','borrower', r.borrower_id, null, 'b_due3:'||r.id, r.id);
    elsif r.due_on = today then
      perform public.notify_enqueue('b_due0','borrower', r.borrower_id, null, 'b_due0:'||r.id, r.id);
    elsif r.due_on = today - 1 then
      perform public.notify_enqueue('b_late','borrower', r.borrower_id, null, 'b_late:'||r.id, r.id);
    elsif r.due_on = today - 3 and r.guarantor_id is not null then
      perform public.notify_enqueue('g_late','voucher', r.guarantor_id, null, 'g_late:'||r.id, r.id);
    end if;
  end loop;
  if extract(day from today) = 1 then
    for l in select * from public.lenders where start_date < today loop
      perform public.notify_enqueue('l_statement','investor', null, l.email,
        'l_statement:'||l.id||':'||to_char(today - 1, 'YYYY-MM'), null, l.id, null, to_char(today - 1, 'YYYY-MM'));
    end loop;
  end if;
end $$;
revoke all on function public.notify_daily() from public, anon, authenticated;

-- 6. Schedules. 01:00 UTC = 9:00 Manila. The sender runs every 5 minutes and only drains the outbox.
select cron.unschedule(jobid) from cron.job where jobname in ('arigato-notify-daily','arigato-notify-send');
select cron.schedule('arigato-notify-daily', '0 1 * * *', $$select public.notify_daily()$$);
select cron.schedule('arigato-notify-send', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://xyeueeiurwauowxiomov.supabase.co/functions/v1/notify',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 20000)
$$);
