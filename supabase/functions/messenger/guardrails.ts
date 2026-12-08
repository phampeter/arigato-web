// Post-checks on every AI reply before it is sent. If a reply breaks a rule it is
// replaced with a fixed safe text plus a "Talk to a person" quick reply.

/** Peso amounts the assistant may always mention (published on the site). */
export const PUBLISHED_AMOUNTS = [1000, 2000, 3000, 5000];

export type Violation =
  | "credential"
  | "approval_promise"
  | "rate"
  | "unknown_amount"
  | "consent_in_chat";

const CREDENTIAL = /\b(m-?pin|otp|one[-\s]?time\s+(pin|password|code)|password|passcode|pin\s*code|cvv)\b/i;

const APPROVAL = [
  /\bguarantee(d|s)?\b/i,
  /\b(100\s?%|sure|surely|definitely|certainly)\s+(be\s+)?approv/i,
  /\b(you('|’)?ll|you\s+will|you\s+are|you('|’)?re)\s+(definitely\s+|surely\s+|sure\s+to\s+be\s+|going\s+to\s+be\s+)?(be\s+)?approved\b/i,
  /\bpre-?approved\b/i,
  /\bsiguradong\s+(ma-?)?aprub|\bsigurado\s+(ka\s+)?(na\s+)?(ma-?)?aprub|\bsiguradong\s+approved\b/i,
  /\b(ma-?a-?approve|maa-?aprubahan)\s+ka\b/i,
  /\bapproved\s+ka\s+(na\s+)?(sigurado|for\s+sure)\b/i,
];

const RATE = [
  /\d\s*%/,
  /\b\d+(\.\d+)?\s*(percent|porsiyento|porsyento|per\s*cent)\b/i,
  /\b(interest|interes|tubo|patong)\b[^.?!]{0,40}\d/i,
  /\bAPR\b/,
];

// Peso amounts: ₱5,000 / P5000 / PHP 5,000 / 5,000 pesos / 5k
const PESO = /(?:₱|\bPHP\s?|\bPhp\s?|\bP(?=\s?\d))\s?(\d[\d,]*(?:\.\d+)?)(\s?k\b)?|\b(\d[\d,]*(?:\.\d+)?)(\s?k)?\s?(?:pesos?|piso)\b/gi;

function toNumber(digits: string, k?: string): number {
  const n = Number(digits.replace(/,/g, ""));
  return k ? n * 1000 : n;
}

export function pesoAmounts(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(PESO)) {
    const digits = m[1] ?? m[3];
    const k = m[2] ?? m[4];
    if (digits) out.push(toNumber(digits, k?.trim()));
  }
  return out;
}

// Telling someone their chat message counts as consent.
const CONSENT = [
  /\b(i('|’)ve|i\s+have|we('|’)ve|we\s+have)\s+(recorded|noted|accepted|registered)\s+(your\s+)?(vouch|consent|agreement|acceptance)\b/i,
  /\b(your\s+)?(vouch|consent|acceptance)\s+(is|has\s+been)\s+(recorded|confirmed|accepted)\b/i,
  /\b(i('|’)ll|i\s+will|we('|’)ll|we\s+will)\s+(send|transfer)\s+(the\s+)?(money|cash|₱)/i,
];

export function checkReply(text: string, allowedAmounts: Iterable<number> = []): Violation[] {
  const v: Violation[] = [];
  if (CREDENTIAL.test(text)) v.push("credential");
  if (APPROVAL.some((r) => r.test(text))) v.push("approval_promise");
  if (RATE.some((r) => r.test(text))) v.push("rate");
  const allowed = new Set<number>([...PUBLISHED_AMOUNTS, ...allowedAmounts]);
  if (pesoAmounts(text).some((n) => !allowed.has(n))) v.push("unknown_amount");
  if (CONSENT.some((r) => r.test(text))) v.push("consent_in_chat");
  return v;
}

/** Collect numbers that came from the database (tool results) so the reply may quote them. */
// deno-lint-ignore no-explicit-any
export function amountsFromDb(rows: any[]): number[] {
  const out: number[] = [];
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    for (const k of ["amount", "fee", "total_due"]) {
      const n = r[k];
      if (typeof n === "number" && Number.isFinite(n)) out.push(n);
    }
  }
  return out;
}

/** Trim to at most `max` chars, cutting at a sentence end where possible. */
export function clamp(text: string, max = 600): string {
  const t = text.replace(/\*\*|__|^#+\s*/gm, "").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  return (end > max * 0.5 ? cut.slice(0, end + 1) : cut.slice(0, max - 1) + "…").trim();
}
