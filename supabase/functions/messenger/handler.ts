// Webhook handler: verification, signature check, routing, the AI turn, guardrails, sending.

import type { ContentBlock, Msg, ModelClient, ToolResultBlock, ToolUseBlock } from "./anthropic.ts";
import { type Outgoing, QR, type Sender, starters } from "./graph.ts";
import { amountsFromDb, checkReply, clamp, type Violation } from "./guardrails.ts";
import { disclosure, systemPrompt, TEXT } from "./prompt.ts";
import { eventsOf, looksTagalog, redact, refContext, type Routed, routeEvent, wantsHuman } from "./routing.ts";
import { verifySignature } from "./signature.ts";
import type { Store, Thread } from "./store.ts";
import { doHandoff, runTool, TOOL_DEFS, type Turn } from "./tools.ts";

export type Deps = {
  store: Store;
  sender: Sender;
  model: ModelClient;
  env: { appSecret: string; verifyToken: string; model: string };
  now?: () => Date;
  /** Run work after the 200 is returned (EdgeRuntime.waitUntil). If absent, work is awaited. */
  background?: (p: Promise<unknown>) => void;
  log?: (...a: unknown[]) => void;
};

const HISTORY_TURNS = 20; // messages loaded for the model (~10 exchanges); table keeps 40 rows
const MAX_TOOL_ROUNDS = 4;
const DAY_MS = 24 * 3600 * 1000;

export function handleVerify(url: URL, verifyToken: string): Response {
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  if (mode === "subscribe" && verifyToken && token === verifyToken && challenge) {
    return new Response(challenge, { status: 200, headers: { "content-type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

export async function handleRequest(req: Request, deps: Deps): Promise<Response> {
  const url = new URL(req.url);
  if (req.method === "GET") return handleVerify(url, deps.env.verifyToken);
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const raw = await req.text();
  const ok = await verifySignature(raw, req.headers.get("x-hub-signature-256"), deps.env.appSecret);
  if (!ok) return new Response("Bad signature", { status: 401 });

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  const work = processAll(eventsOf(body), deps).catch((e) => (deps.log ?? console.error)("process error", e));
  if (deps.background) deps.background(work);
  else await work;
  // Meta wants a fast 200; the AI turn runs in the background when possible.
  return new Response("EVENT_RECEIVED", { status: 200 });
}

// deno-lint-ignore no-explicit-any
export async function processAll(events: any[], deps: Deps) {
  // One at a time so a person's messages are answered in order.
  for (const ev of events) {
    try {
      await processEvent(ev, deps);
    } catch (e) {
      (deps.log ?? console.error)("event error", e);
    }
  }
}

function inboundText(r: Routed): string {
  if (r.kind === "text") return redact(r.text);
  if (r.kind === "payload") return `[tapped button: ${r.text || r.payload}]`;
  if (r.kind === "attachment") return "[sent an attachment]";
  return "";
}

async function handleLinkRef(ref: string, thread: Thread, store: Store): Promise<"linked" | "failed" | "none"> {
  if (!ref.startsWith("link_")) {
    await store.updateThread(thread.psid, { last_ref: ref });
    thread.last_ref = ref;
    return "none";
  }
  const userId = await store.consumeLink(ref.slice(5), thread.psid);
  if (userId) {
    thread.user_id = userId;
    return "linked";
  }
  return "failed";
}

export async function processEvent(
  // deno-lint-ignore no-explicit-any
  ev: any,
  deps: Deps,
): Promise<void> {
  const { store, sender } = deps;
  const now = (deps.now ?? (() => new Date()))();
  const r = routeEvent(ev);
  if (r.kind === "ignore") return;

  let thread = await store.getThread(r.psid);
  if (!thread) thread = await store.createThread(r.psid);

  // A referral on an existing thread is not a message: record it, don't reply.
  if (r.kind === "referral") {
    await handleLinkRef(r.ref, thread, store);
    return;
  }

  const userText = r.kind === "text" ? r.text : r.kind === "payload" ? (r.text ?? "") : "";
  const stored = inboundText(r);
  const fresh = await store.addMessage(r.psid, "user", stored, r.mid);
  if (!fresh) return; // webhook retry of something already handled

  const lastIn = thread.last_inbound_at ? Date.parse(thread.last_inbound_at) : 0;
  const needsDisclosure = !thread.disclosed_at || now.getTime() - lastIn > DAY_MS;
  await store.updateThread(r.psid, { last_inbound_at: now.toISOString() });

  let linkState: "linked" | "failed" | "none" = "none";
  if (r.kind === "payload" && r.ref) linkState = await handleLinkRef(r.ref, thread, store);

  // A person is handling this chat: store the message, stay quiet.
  if (thread.handoff) return;

  const tl = looksTagalog(userText);
  const turn: Turn = { thread, tagalog: tl, lastUserText: stored, buttons: [], quickReplies: [], dbRows: [], handedOff: false };

  const psid = r.psid;
  async function reply(out: Outgoing, disclosed = false) {
    await sender.send(psid, out);
    await store.addMessage(psid, "assistant", out.text);
    if (disclosed) await store.updateThread(psid, { disclosed_at: now.toISOString() });
  }

  // ---- Fixed paths (no AI) ----
  if (r.kind === "payload" && r.payload === "GET_STARTED") {
    let text = TEXT.welcome(tl);
    if (linkState === "linked") text += " " + TEXT.linked(tl);
    if (linkState === "failed") text += " " + TEXT.linkFailed(tl);
    await reply({ type: "text", text, quickReplies: starters(tl) }, true);
    return;
  }
  if ((r.kind === "payload" && r.payload === "HUMAN") || (r.kind === "text" && wantsHuman(r.text))) {
    await doHandoff(turn, store, r.kind === "payload" ? "tapped Talk to a person" : "asked for a person / sensitive topic");
    const pre = needsDisclosure ? disclosure(tl) + " " : "";
    await reply({ type: "text", text: pre + TEXT.holding(tl) }, needsDisclosure);
    return;
  }
  if (r.kind === "attachment") {
    const pre = needsDisclosure ? disclosure(tl) + " " : "";
    await reply({ type: "text", text: pre + TEXT.attachment(tl), quickReplies: starters(tl) }, needsDisclosure);
    return;
  }

  // ---- AI turn ----
  await sender.typing(r.psid).catch(() => {});
  let out: Outgoing;
  try {
    const text = await aiTurn(turn, deps, now, linkState);
    if (turn.handedOff) {
      await reply({ type: "text", text: (needsDisclosure ? disclosure(tl) + " " : "") + TEXT.holding(tl) }, needsDisclosure);
      return;
    }
    out = buildReply(text, turn, needsDisclosure);
  } catch (e) {
    (deps.log ?? console.error)("ai error", e);
    out = {
      type: "text",
      text: (needsDisclosure ? disclosure(tl) + " " : "") + TEXT.error(tl),
      quickReplies: [QR.human(tl), QR.how(tl)],
    };
  }
  await reply(out, needsDisclosure);
}

/** Apply guardrails and shape the final bubble. Exported for tests. */
export function buildReply(modelText: string, turn: Turn, needsDisclosure: boolean): Outgoing & { violations?: Violation[] } {
  const tl = turn.tagalog;
  let text = clamp(modelText, 480);
  let quickReplies = turn.quickReplies;
  const violations = checkReply(text, amountsFromDb(turn.dbRows));
  if (!text || violations.length) {
    text = (violations.includes("credential") ? TEXT.credentialWarning(tl) + " " : "") + TEXT.fallback(tl);
    quickReplies = [QR.human(tl), QR.how(tl)];
  }
  if (needsDisclosure) text = disclosure(tl) + "\n\n" + text;
  const base = turn.buttons.length
    ? { type: "buttons" as const, text, buttons: turn.buttons, quickReplies }
    : { type: "text" as const, text, quickReplies };
  return violations.length ? { ...base, violations } : base;
}

function mergeHistory(rows: { role: "user" | "assistant"; text: string }[]): Msg[] {
  const out: Msg[] = [];
  for (const m of rows) {
    const last = out[out.length - 1];
    if (last && last.role === m.role && typeof last.content === "string") last.content += "\n" + m.text;
    else out.push({ role: m.role, content: m.text });
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

export async function aiTurn(turn: Turn, deps: Deps, now: Date, linkState: string): Promise<string> {
  const rows = await deps.store.history(turn.thread.psid, HISTORY_TURNS);
  const messages = mergeHistory(rows);
  if (!messages.length) messages.push({ role: "user", content: turn.lastUserText });
  let refHint = refContext(turn.thread.last_ref);
  if (linkState === "linked") refHint = (refHint ? refHint + " " : "") + "They just linked this chat to their account; tell them it worked.";
  if (linkState === "failed") refHint = (refHint ? refHint + " " : "") + "Their account link expired or was used; ask them to tap 'Message us' on their status page again.";
  const system = systemPrompt({ linked: !!turn.thread.user_id, refHint, today: now.toISOString().slice(0, 10) });

  let last: ContentBlock[] = [];
  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const res = await deps.model.create({ model: deps.env.model, max_tokens: 400, system, tools: TOOL_DEFS, messages });
    last = res.content;
    messages.push({ role: "assistant", content: res.content });
    const uses = res.content.filter((b): b is ToolUseBlock => b.type === "tool_use");
    if (res.stop_reason !== "tool_use" || !uses.length) break;
    const results: ToolResultBlock[] = [];
    for (const u of uses) {
      try {
        const o = await runTool(u.name, u.input ?? {}, turn, deps.store);
        results.push({ type: "tool_result", tool_use_id: u.id, content: o.content, ...(o.isError ? { is_error: true } : {}) });
      } catch (e) {
        (deps.log ?? console.error)("tool error", u.name, e);
        results.push({ type: "tool_result", tool_use_id: u.id, content: "Tool failed. Apologise briefly and offer a person.", is_error: true });
      }
    }
    messages.push({ role: "user", content: results });
    if (turn.handedOff) return "";
    if (round === MAX_TOOL_ROUNDS - 1) last = [];
  }
  return last.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join(" ").trim();
}
