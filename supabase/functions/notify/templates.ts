// Arigato update emails. Pure functions: no network, no Deno APIs, so they can be previewed and tested anywhere.
// Borrowers and vouchers get English and Tagalog in one email (we don't store a language choice yet).
// Investors get English. Never add rates, fees, licences or promises here that the team hasn't confirmed.

export type ReqCtx = {
  borrower: string; voucher: string | null;
  amount: number; fee: number; total: number; dueOn: string | null; // YYYY-MM-DD
};
export type InvCtx = {
  name: string; currency: string; principal: number; monthlyRate: number;
  payment?: { amount: number; paidOn: string; note: string | null };
  paidToDate: number; paidInPeriod: number; periodLabel: string | null;
  next: { date: string; amount: number };
  pool: { families: number; loans: number; lent: number; repaid: number };
};
export type Links = { site: string; messenger: string };
export type Email = { subject: string; html: string; text: string };

const NAVY = "#0B1B45", GREEN = "#2BD98F", GREY = "#5A6578";
const MON_EN = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const MON_TL = ["Ene","Peb","Mar","Abr","May","Hun","Hul","Ago","Set","Okt","Nob","Dis"];
const MONTH_EN = ["January","February","March","April","May","June","July","August","September","October","November","December"];

export function dateEn(d: string) { const [y, m, dd] = d.split("-").map(Number); return `${MON_EN[m - 1]} ${dd}, ${y}`; }
export function dateTl(d: string) { const [y, m, dd] = d.split("-").map(Number); return `${MON_TL[m - 1]} ${dd}, ${y}`; }
export function periodLabel(p: string) { const [y, m] = p.split("-").map(Number); return `${MONTH_EN[m - 1]} ${y}`; }
export function peso(n: number) { return "₱" + Math.round(n).toLocaleString("en-US"); }
export function money(n: number, cur: string) {
  const sym: Record<string, string> = { USD: "$", SGD: "S$", PHP: "₱" };
  const v = Number(n), whole = Math.abs(v - Math.round(v)) < 0.005;
  return (sym[cur] ?? cur + " ") + v.toLocaleString("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
}
function esc(s: string) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!)); }

// One block of copy per language. Paragraph strings may contain **bold** markers.
type Block = { title: string; paras: string[] };
type Cta = { en: string; tl?: string; url: string } | null;

function md(s: string) { return esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>"); }
function plain(s: string) { return s.replace(/\*\*(.+?)\*\*/g, "$1"); }

function layout(blocks: Block[], cta: Cta, rows: [string, string][] | null, foot: string): string {
  const btn = cta ? `<tr><td style="padding:8px 0 24px"><a href="${esc(cta.url)}" style="display:inline-block;background:${GREEN};color:${NAVY};font-weight:800;font-size:17px;text-decoration:none;padding:14px 26px;border-radius:999px">${esc(cta.tl ? `${cta.en} · ${cta.tl}` : cta.en)}</a></td></tr>` : "";
  const table = rows ? `<tr><td style="padding:4px 0 20px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="padding:10px 0;border-bottom:1px solid #E6EAF0;color:${GREY};font-size:15px">${esc(k)}</td><td align="right" style="padding:10px 0;border-bottom:1px solid #E6EAF0;color:${NAVY};font-size:15px;font-weight:700">${esc(v)}</td></tr>`).join("")}</table></td></tr>` : "";
  const body = blocks.map((b, i) => `${i ? `<tr><td style="padding:8px 0 18px"><hr style="border:0;border-top:1px solid #E6EAF0;margin:0"></td></tr>` : ""}<tr><td style="padding:0 0 10px;font-size:22px;line-height:1.25;font-weight:800;color:${NAVY}">${esc(b.title)}</td></tr>${b.paras.map((p) => `<tr><td style="padding:0 0 12px;font-size:16px;line-height:1.5;color:#1E2A44">${md(p)}</td></tr>`).join("")}${i === 0 ? table + btn : ""}`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#F4F6FA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6FA"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:18px"><tr><td style="padding:22px 24px 6px;font-weight:800;letter-spacing:.08em;color:${NAVY};font-size:15px">ARIGATO</td></tr><tr><td style="padding:10px 24px 8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${body}</table></td></tr><tr><td style="padding:0 24px 22px;font-size:13px;line-height:1.5;color:${GREY}">${md(foot)}</td></tr></table></td></tr></table></body></html>`;
}
function textOf(blocks: Block[], cta: Cta, rows: [string, string][] | null, foot: string): string {
  const parts: string[] = [];
  blocks.forEach((b, i) => {
    if (i) parts.push("—");
    parts.push(b.title, ...b.paras.map(plain));
    if (i === 0 && rows) parts.push(rows.map(([k, v]) => `${k}: ${v}`).join("\n"));
    if (i === 0 && cta) parts.push(`${cta.en}: ${cta.url}`);
  });
  parts.push("", plain(foot));
  return parts.join("\n\n");
}

const SAFE_EN = "**Stay safe.** We never ask for your GCash MPIN or OTP. Our only Facebook Page is facebook.com/joinarigato.";
const SAFE_TL = "**Mag-ingat.** Hindi namin hihingin ang GCash MPIN o OTP mo. Ang tanging Facebook Page namin ay facebook.com/joinarigato.";
const FOOT_FAMILY = `${SAFE_EN} ${SAFE_TL} You got this email because you used Arigato. Natanggap mo ito dahil ginamit mo ang Arigato.`;

function family(subject: string, en: Block, tl: Block, cta: Cta): Email {
  return { subject, html: layout([en, tl], cta, null, FOOT_FAMILY), text: textOf([en, tl], cta, null, FOOT_FAMILY) };
}

export function renderRequest(kind: string, c: ReqCtx, L: Links): Email {
  const amt = peso(c.amount), tot = peso(c.total), B = c.borrower || "there", G = c.voucher || "";
  const dueEn = c.dueOn ? dateEn(c.dueOn) : "", dueTl = c.dueOn ? dateTl(c.dueOn) : "";
  const pay = { en: "Message us to pay", tl: "Mag-message para magbayad", url: L.messenger };
  const apply = `${L.site}/apply.html`;
  switch (kind) {
    case "b_requested": return family(`Request received: ${amt} · Natanggap ang hiling mo`,
      { title: `We got your request for ${amt}`, paras: [`Hi ${B}! Now we wait for your family abroad to say yes. If you haven't sent them your link yet, send it now.`, "We'll email you as soon as they answer."] },
      { title: `Natanggap namin ang hiling mo na ${amt}`, paras: [`Hi ${B}! Hinihintay na lang namin ang "oo" ng pamilya mo sa abroad. Kung hindi mo pa naipapadala ang link mo, ipadala na ngayon.`, "Mag-e-email kami agad kapag sumagot na sila."] },
      { en: "See your request", tl: "Tingnan", url: apply });
    case "b_vouched": return family(`${G || "Your family"} said yes · Pumayag na`,
      { title: `${G || "Your family"} said yes!`, paras: [`Tap below to accept your **${amt}**. You pay back **${tot}** within 30 days after we send it.`] },
      { title: `Pumayag si ${G || "ang pamilya mo"}!`, paras: [`I-tap sa ibaba para tanggapin ang **${amt}** mo. Babayaran mo ang **${tot}** sa loob ng 30 araw mula nang maipadala namin.`] },
      { en: "Accept", tl: "Tanggapin", url: apply });
    case "b_declined": return family("Your request didn't go through · Hindi natuloy",
      { title: "This request didn't go through", paras: [`Hi ${B}. Your family member said no this time. You can ask someone else in your family.`] },
      { title: "Hindi natuloy ang hiling na ito", paras: [`Hi ${B}. Hindi pumayag ang kapamilya mo ngayon. Puwede kang humingi sa ibang kapamilya.`] },
      { en: "Ask someone else", tl: "Humingi sa iba", url: apply });
    case "b_sent": return family(`We sent ${amt} to your GCash · Naipadala na`,
      { title: `We sent ${amt} to your GCash`, paras: [`Hi ${B}! Please pay back **${tot}** by **${dueEn}**.`, "To pay, message us on Messenger."] },
      { title: `Naipadala na namin ang ${amt} sa GCash mo`, paras: [`Hi ${B}! Pakibayaran ang **${tot}** bago o sa **${dueTl}**.`, "Para magbayad, i-message kami sa Messenger."] },
      pay);
    case "b_due3": return family(`Reminder: ${tot} due ${dueEn} · Paalala`,
      { title: `${tot} is due in 3 days`, paras: [`Hi ${B}, a friendly reminder: your payment of **${tot}** is due on **${dueEn}**. To pay, message us on Messenger.`] },
      { title: `${tot}, dapat bayaran sa loob ng 3 araw`, paras: [`Hi ${B}, paalala lang: ang bayad mo na **${tot}** ay dapat sa **${dueTl}**. Para magbayad, i-message kami sa Messenger.`] },
      pay);
    case "b_due0": return family(`Today: ${tot} is due · Ngayon ang bayad`,
      { title: `Today is the due date`, paras: [`Hi ${B}, your payment of **${tot}** is due today. To pay, message us on Messenger. Thank you!`] },
      { title: `Ngayon ang araw ng bayad`, paras: [`Hi ${B}, ngayon ang bayad mo na **${tot}**. Para magbayad, i-message kami sa Messenger. Salamat!`] },
      pay);
    case "b_late": return family(`Your payment was due yesterday · Lampas na ang bayad`,
      { title: `Your payment was due yesterday`, paras: [`Hi ${B}, your payment of **${tot}** was due on ${dueEn}. If you need more time, tell us on Messenger. We're here to help.`] },
      { title: `Lampas na ng isang araw ang bayad mo`, paras: [`Hi ${B}, ang bayad mo na **${tot}** ay dapat noong ${dueTl}. Kung kailangan mo ng dagdag na oras, sabihin sa amin sa Messenger. Nandito kami para tumulong.`] },
      pay);
    case "b_repaid": return family(`Paid in full. Thank you! · Bayad na. Salamat!`,
      { title: `Paid in full. Thank you, ${B}!`, paras: [`You paid back **${tot}**.${G ? ` ${G} will be glad to hear it.` : ""}`] },
      { title: `Bayad na nang buo. Salamat, ${B}!`, paras: [`Nabayaran mo na ang **${tot}**.${G ? ` Matutuwa si ${G} na malaman ito.` : ""}`] },
      null);
    case "g_sent": return family(`We sent ${B} ${amt} · Naipadala na kay ${B}`,
      { title: `We sent ${B} ${amt}`, paras: [`Thank you for vouching. ${B} pays back **${tot}** by **${dueEn}**. We'll tell you when it's paid.`] },
      { title: `Naipadala na namin kay ${B} ang ${amt}`, paras: [`Salamat sa pag-vouch mo. Babayaran ni ${B} ang **${tot}** bago o sa **${dueTl}**. Sasabihan ka namin kapag bayad na.`] },
      null);
    case "g_repaid": return family(`${B} paid back in full · Bayad na si ${B}`,
      { title: `${B} paid back in full`, paras: [`Your yes helped ${B}, and ${B} paid back **${tot}**. Thank you for looking out for your family.`] },
      { title: `Bayad na nang buo si ${B}`, paras: [`Natulungan si ${B} dahil sa "oo" mo, at nabayaran na niya ang **${tot}**. Salamat sa pag-aalaga sa pamilya mo.`] },
      null);
    case "g_late": return family(`${B}'s payment is late · Lampas na ang bayad ni ${B}`,
      { title: `${B}'s payment is 3 days late`, paras: [`${B}'s payment of **${tot}** was due on ${dueEn}. We've reminded ${B}. A quick message from you can help.`, "If they can't pay, we'll contact you, as you agreed when you vouched."] },
      { title: `Lampas na ng 3 araw ang bayad ni ${B}`, paras: [`Ang bayad ni ${B} na **${tot}** ay dapat noong ${dueTl}. Napaalalahanan na namin si ${B}. Makakatulong ang isang mensahe mula sa iyo.`, "Kung hindi siya makabayad, kokontakin ka namin, ayon sa pinagkasunduan nang mag-vouch ka."] },
      { en: "Message us", tl: "I-message kami", url: L.messenger });
  }
  throw new Error("unknown kind " + kind);
}

const FOOT_INV = "You're getting this because you're an Arigato investor. Questions? Reply to this email.";

export function renderInvestor(kind: string, c: InvCtx, L: Links): Email {
  const cur = c.currency, cta = { en: "Open your dashboard", url: `${L.site}/lenders.html` };
  const nextLine = `${money(c.next.amount, cur)} on ${dateEn(c.next.date)}`;
  if (kind === "l_paid" && c.payment) {
    const p = c.payment;
    const b: Block = { title: `We paid you ${money(p.amount, cur)} in interest`, paras: [`Hi ${c.name}, we paid you **${money(p.amount, cur)}** on ${dateEn(p.paidOn)}${p.note ? ` (${p.note})` : ""}.`] };
    const rows: [string, string][] = [["Interest paid to date", money(c.paidToDate, cur)], ["Next interest payment", nextLine], ["Your capital", money(c.principal, cur)]];
    return { subject: `Interest paid: ${money(p.amount, cur)}`, html: layout([b], cta, rows, FOOT_INV), text: textOf([b], cta, rows, FOOT_INV) };
  }
  if (kind === "l_statement") {
    const per = c.periodLabel ?? "";
    const b: Block = { title: `Your statement for ${per}`, paras: [`Hi ${c.name}, here's where your investment stands.`] };
    const rows: [string, string][] = [
      ["Your capital", money(c.principal, cur)],
      ["Rate", `${+(c.monthlyRate * 100).toFixed(2)}% a month`],
      [`Interest paid in ${per.split(" ")[0]}`, money(c.paidInPeriod, cur)],
      ["Interest paid to date", money(c.paidToDate, cur)],
      ["Next interest payment", nextLine],
    ];
    const work: Block = { title: "Your capital at work", paras: [`Across all Arigato loans: **${c.pool.families}** families helped, **${c.pool.loans}** loans funded, **${peso(c.pool.lent)}** lent out, **${peso(c.pool.repaid)}** paid back.`] };
    return { subject: `Your Arigato statement · ${per}`, html: layout([b, work], cta, rows, FOOT_INV), text: textOf([b, work], cta, rows, FOOT_INV) };
  }
  throw new Error("unknown kind " + kind);
}

// Next interest date: the next monthly anniversary of start_date after today (same rule as the dashboard).
export function nextInterestDate(start: string, today: string): string {
  const [y, m, d] = start.split("-").map(Number);
  for (let i = 1; i < 1200; i++) {
    const dt = new Date(Date.UTC(y, m - 1 + i, d));
    const s = dt.toISOString().slice(0, 10);
    if (s > today) return s;
  }
  return today;
}
