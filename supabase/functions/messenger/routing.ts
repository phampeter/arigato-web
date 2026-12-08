// Turns one Messenger webhook "messaging" event into something the handler can act on.

export const PAYLOADS = {
  GET_STARTED: "GET_STARTED",
  BORROW_START: "BORROW_START",
  VOUCH_START: "VOUCH_START",
  HOW: "HOW",
  HUMAN: "HUMAN",
  MY_LOAN: "MY_LOAN",
} as const;
export type Payload = typeof PAYLOADS[keyof typeof PAYLOADS];
const KNOWN = new Set<string>(Object.values(PAYLOADS));

export type Routed =
  | { kind: "ignore"; psid?: string; why: string }
  | { kind: "payload"; psid: string; payload: Payload; mid?: string; ref?: string; text?: string }
  | { kind: "text"; psid: string; text: string; mid?: string }
  | { kind: "attachment"; psid: string; mid?: string }
  | { kind: "referral"; psid: string; ref: string };

// deno-lint-ignore no-explicit-any
type Ev = any;

/** m.me ref values: alphanumerics, -, _ and = only (Meta docs). */
export function cleanRef(ref: unknown): string | undefined {
  if (typeof ref !== "string") return undefined;
  const r = ref.trim().slice(0, 200);
  return /^[A-Za-z0-9_=-]+$/.test(r) ? r : undefined;
}

export function routeEvent(ev: Ev): Routed {
  const psid: string | undefined = ev?.sender?.id;
  if (!psid) return { kind: "ignore", why: "no sender" };
  if (ev.message?.is_echo) return { kind: "ignore", psid, why: "echo" };
  if (ev.delivery || ev.read || ev.reaction) return { kind: "ignore", psid, why: "receipt" };

  if (ev.postback) {
    const p = String(ev.postback.payload ?? "");
    const ref = cleanRef(ev.postback.referral?.ref);
    if (KNOWN.has(p)) {
      return { kind: "payload", psid, payload: p as Payload, mid: ev.postback.mid, ref, text: ev.postback.title };
    }
    // Unknown postback: treat its title as text so the assistant can still help.
    const t = String(ev.postback.title ?? "").trim();
    return t ? { kind: "text", psid, text: t, mid: ev.postback.mid } : { kind: "ignore", psid, why: "unknown postback" };
  }

  if (ev.message) {
    const m = ev.message;
    const qr = m.quick_reply?.payload;
    if (typeof qr === "string" && KNOWN.has(qr)) {
      return { kind: "payload", psid, payload: qr as Payload, mid: m.mid, text: m.text };
    }
    if (typeof m.text === "string" && m.text.trim()) {
      return { kind: "text", psid, text: m.text.trim().slice(0, 2000), mid: m.mid };
    }
    if (Array.isArray(m.attachments) && m.attachments.length) return { kind: "attachment", psid, mid: m.mid };
    return { kind: "ignore", psid, why: "empty message" };
  }

  if (ev.referral) {
    const ref = cleanRef(ev.referral.ref);
    return ref ? { kind: "referral", psid, ref } : { kind: "ignore", psid, why: "referral without ref" };
  }
  return { kind: "ignore", psid, why: "unhandled event" };
}

/** Flatten a webhook body into its messaging events (oldest first). */
// deno-lint-ignore no-explicit-any
export function eventsOf(body: any): Ev[] {
  if (body?.object !== "page" || !Array.isArray(body.entry)) return [];
  const out: Ev[] = [];
  for (const e of body.entry) if (Array.isArray(e.messaging)) out.push(...e.messaging);
  return out.sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
}

/** Context a ref gives the assistant. */
export function refContext(ref?: string | null): string | undefined {
  if (!ref) return undefined;
  if (ref.startsWith("vouch_")) return "They came from the page for family abroad who vouch (vouch.html).";
  if (ref.startsWith("borrow_")) return "They came from the page for borrowers in the Philippines (borrow.html).";
  if (ref.startsWith("web_")) return "They came from the apply website.";
  if (ref.startsWith("site_")) return "They came from the homepage.";
  return undefined;
}

// Words that mean "get me a person" or a legal/collections dispute. Checked before any AI call.
const HANDOFF_PATTERNS: RegExp[] = [
  /\b(talk|speak|chat)\s+(to|with)\s+(a\s+)?(real\s+)?(person|human|agent|someone|staff|joy)\b/i,
  /\b(real|actual|live)\s+(person|human|agent)\b/i,
  /\b(want|need|gusto|kailangan)\s+(ko\s+)?(ng\s+)?(to\s+talk\s+to\s+)?(a\s+)?(person|human|agent|tao)\b/i,
  /\b(totoong|tunay na)\s+tao\b/i,
  /\bkausap(in)?\s+(ng\s+|ang\s+)?(tao|staff|agent)\b/i,
  /\b(lawyer|attorney|abogado|abugado|demanda|sue|lawsuit|court|korte)\b/i,
  /\b(harass\w*|threat\w*|banta|scam\w*|fraud|manloloko)\b/i,
  /\b(complain\w*|reklamo|dispute)\b/i,
  /\b(police|pulis|NPC|SEC|BSP)\b/,
  /\b(collector|collection agent|maniningil)\b/i,
];

export function wantsHuman(text: string): boolean {
  return HANDOFF_PATTERNS.some((r) => r.test(text));
}

const TAGALOG_HINTS = /\b(po|opo|ako|ko|mo|ng|na|sa|ba|ang|kailangan|pera|utang|paano|magkano|pwede|puwede|salamat|hindi|oo|wala|ano|kasi|naman|lang)\b/gi;
/** Rough check: does the person write Tagalog/Taglish? Used only for fixed fallback texts. */
export function looksTagalog(text: string): boolean {
  return (text.match(TAGALOG_HINTS)?.length ?? 0) >= 2;
}

/** Remove GCash / phone numbers and long digit runs before storing or sending to the model. */
export function redact(text: string): string {
  return text
    .replace(/(\+?63|0)9\d{2}[\s-]?\d{3}[\s-]?\d{4}\b/g, "[number removed]")
    .replace(/\b\d{4,8}\b(?=\s*(is my|ang)?\s*(otp|mpin|pin|code)\b)/gi, "[number removed]")
    .replace(/\b(otp|mpin|pin|code)\s*(is|:|ay)?\s*\d{4,8}\b/gi, "$1 [number removed]")
    .replace(/\b\d{10,}\b/g, "[number removed]");
}
