// Sends queued Arigato update emails (public.notifications) through Resend.
// Called every 5 minutes by pg_cron (see supabase/notify.sql). It only drains the outbox, so it is safe to call
// without a login: it never returns message contents, only counts.
// Off until notify_settings.enabled = true and the RESEND_API_KEY secret is set.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { nextInterestDate, periodLabel, renderInvestor, renderRequest, type Email } from "./templates.ts";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { "Content-Type": "application/json" } });

function manila(): { date: string; hour: number } {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false }).formatToParts(new Date());
  const g = (t: string) => p.find((x) => x.type === t)!.value;
  return { date: `${g("year")}-${g("month")}-${g("day")}`, hour: Number(g("hour")) % 24 };
}

// deno-lint-ignore no-explicit-any
async function build(row: any, links: { site: string; messenger: string }, today: string): Promise<Email | null> {
  if (row.request_id) {
    const { data: r } = await sb.from("requests").select("borrower_first_name,guarantor_first_name,amount,fee,total_due,due_on").eq("id", row.request_id).maybeSingle();
    if (!r) return null;
    return renderRequest(row.kind, { borrower: r.borrower_first_name, voucher: r.guarantor_first_name, amount: r.amount, fee: r.fee, total: r.total_due, dueOn: r.due_on }, links);
  }
  if (row.lender_id) {
    const { data: l } = await sb.from("lenders").select("id,name,principal,currency,monthly_rate,start_date").eq("id", row.lender_id).maybeSingle();
    if (!l) return null;
    const { data: pays } = await sb.from("lender_payments").select("id,paid_on,amount,note").eq("lender_id", l.id);
    const all = pays ?? [];
    const paidToDate = all.reduce((a, p) => a + Number(p.amount), 0);
    const paidInPeriod = row.period ? all.filter((p) => String(p.paid_on).startsWith(row.period)).reduce((a, p) => a + Number(p.amount), 0) : 0;
    const pay = row.payment_id ? all.find((p) => p.id === row.payment_id) : undefined;
    const { data: reqs } = await sb.from("requests").select("borrower_id,amount,total_due,status").in("status", ["sent", "repaid"]);
    const rs = reqs ?? [];
    const pool = {
      families: new Set(rs.map((r) => r.borrower_id)).size, loans: rs.length,
      lent: rs.reduce((a, r) => a + r.amount, 0), repaid: rs.filter((r) => r.status === "repaid").reduce((a, r) => a + r.total_due, 0),
    };
    return renderInvestor(row.kind, {
      name: l.name, currency: l.currency, principal: Number(l.principal), monthlyRate: Number(l.monthly_rate),
      payment: pay ? { amount: Number(pay.amount), paidOn: pay.paid_on, note: pay.note } : undefined,
      paidToDate, paidInPeriod, periodLabel: row.period ? periodLabel(row.period) : null,
      next: { date: nextInterestDate(l.start_date, today), amount: Number(l.principal) * Number(l.monthly_rate) }, pool,
    }, links);
  }
  return null;
}

Deno.serve(async () => {
  // Old messages are never sent late (e.g. a reminder queued while sending was off).
  await sb.from("notifications").update({ status: "expired", note: "older than 72 hours" })
    .eq("status", "queued").lt("created_at", new Date(Date.now() - 72 * 3600e3).toISOString());

  const { data: s } = await sb.from("notify_settings").select("*").eq("id", 1).maybeSingle();
  const key = Deno.env.get("RESEND_API_KEY");
  if (!s?.enabled || !key) return json({ sending: false });

  const { date: today, hour } = manila();
  const quiet = hour < 6 || hour >= 22; // borrowers and vouchers only hear from us 6am to 10pm Manila time
  const links = { site: String(s.site_url).replace(/\/+$/, ""), messenger: s.messenger_url };
  const testOnly: string[] = (s.test_only ?? []).map((e: string) => e.toLowerCase());

  const { data: rows } = await sb.from("notifications").select("*").eq("status", "queued").order("created_at").limit(25);
  const out = { sent: 0, skipped: 0, failed: 0, waiting: 0 };
  for (const row of rows ?? []) {
    if (row.audience !== "investor" && quiet) { out.waiting++; continue; }
    if (testOnly.length && !testOnly.includes(row.to_email)) {
      await sb.from("notifications").update({ status: "skipped", note: "test mode: not in test_only" }).eq("id", row.id); out.skipped++; continue;
    }
    let msg: Email | null = null;
    try { msg = await build(row, links, today); } catch (e) { console.error("build", row.id, e); }
    if (!msg) { await sb.from("notifications").update({ status: "skipped", note: "data missing" }).eq("id", row.id); out.skipped++; continue; }
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": row.dedupe },
      body: JSON.stringify({ from: s.from_email, to: [row.to_email], reply_to: s.reply_to, subject: msg.subject, html: msg.html, text: msg.text }),
    });
    if (res.ok) {
      const j = await res.json().catch(() => ({}));
      await sb.from("notifications").update({ status: "sent", sent_at: new Date().toISOString(), provider_id: j.id ?? null, attempts: row.attempts + 1, note: null }).eq("id", row.id);
      out.sent++;
    } else {
      const err = (await res.text()).slice(0, 300);
      const attempts = row.attempts + 1;
      await sb.from("notifications").update({ status: attempts >= 3 ? "failed" : "queued", attempts, note: `Resend ${res.status}: ${err}` }).eq("id", row.id);
      out.failed++;
    }
  }
  return json(out);
});
