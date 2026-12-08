// Run: deno test supabase/functions/messenger/
// No network: Anthropic, Meta and Supabase are all faked.

import { escapeUnicode, signForTest, verifySignature } from "./signature.ts";
import { cleanRef, eventsOf, redact, routeEvent, wantsHuman } from "./routing.ts";
import { checkReply, clamp, pesoAmounts } from "./guardrails.ts";
import { graphSender, messageBody } from "./graph.ts";
import { anthropicClient } from "./anthropic.ts";
import { restStore } from "./store.ts";
import { buildReply, type Deps, handleRequest } from "./handler.ts";
import { runTool, TOOL_DEFS, type Turn } from "./tools.ts";
import { FakeSender, FakeStore, msgEvent, postbackEvent, ScriptedModel, text, toolCall, webhook } from "./test_helpers.ts";

function assert(cond: unknown, msg = "assertion failed"): asserts cond {
  if (!cond) throw new Error(msg);
}
function eq<T>(a: T, b: T, msg?: string) {
  const sa = JSON.stringify(a), sb = JSON.stringify(b);
  if (sa !== sb) throw new Error(`${msg ?? "not equal"}\n  got:  ${sa}\n  want: ${sb}`);
}

const SECRET = "test_app_secret";
function deps(model: ScriptedModel, store = new FakeStore(), sender = new FakeSender()): Deps & { store: FakeStore; sender: FakeSender } {
  return {
    store,
    sender,
    model,
    env: { appSecret: SECRET, verifyToken: "verify_me", model: "claude-haiku-5-5" },
    now: () => new Date("2026-12-07T10:00:00Z"),
    log: () => {},
  };
}
async function post(d: Deps, body: unknown, sig?: string) {
  const raw = JSON.stringify(body);
  return await handleRequest(
    new Request("https://x/functions/v1/messenger", {
      method: "POST",
      body: raw,
      headers: { "x-hub-signature-256": sig ?? await signForTest(raw, SECRET) },
    }),
    d,
  );
}
function newTurn(_store: FakeStore, userId: string | null = null): Turn {
  return {
    thread: { psid: "P1", user_id: userId, handoff: false, last_ref: null, disclosed_at: null, last_inbound_at: null },
    tagalog: false,
    lastUserText: "hi",
    buttons: [],
    quickReplies: [],
    dbRows: [],
    handedOff: false,
  };
}

// ---------------- Signature ----------------

Deno.test("signature: valid HMAC passes, wrong secret/body/format fails", async () => {
  const raw = '{"object":"page","entry":[]}';
  const sig = await signForTest(raw, SECRET);
  assert(await verifySignature(raw, sig, SECRET));
  assert(await verifySignature(raw, sig.toUpperCase().replace("SHA256=", "sha256="), SECRET), "hex case-insensitive");
  assert(!(await verifySignature(raw, sig, "other")));
  assert(!(await verifySignature(raw + " ", sig, SECRET)));
  assert(!(await verifySignature(raw, null, SECRET)));
  assert(!(await verifySignature(raw, "sha1=abc", SECRET)));
  assert(!(await verifySignature(raw, sig, "")));
});

Deno.test("signature: accepts Meta's escaped-unicode signing of non-ASCII payloads", async () => {
  const raw = '{"text":"Salamat po ₱5,000 ñ"}';
  const sigEscaped = await signForTest(escapeUnicode(raw), SECRET);
  assert(escapeUnicode(raw).includes("\\u20b1"), "lowercase hex escape");
  assert(await verifySignature(raw, sigEscaped, SECRET));
});

Deno.test("webhook: GET verification and POST signature gate", async () => {
  const d = deps(new ScriptedModel([]));
  const ok = await handleRequest(new Request("https://x/?hub.mode=subscribe&hub.verify_token=verify_me&hub.challenge=12345"), d);
  eq(ok.status, 200);
  eq(await ok.text(), "12345");
  const bad = await handleRequest(new Request("https://x/?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1"), d);
  eq(bad.status, 403);
  const unsigned = await post(d, webhook(msgEvent("P1", "hi")), "sha256=" + "0".repeat(64));
  eq(unsigned.status, 401);
  eq(d.sender.sent.length, 0, "nothing sent on bad signature");
});

// ---------------- Routing ----------------

Deno.test("routing: text, quick reply, postbacks, referral, echo, attachment", () => {
  eq(routeEvent(msgEvent("A", "  hello  ", "m1")), { kind: "text", psid: "A", text: "hello", mid: "m1" });
  const qr = routeEvent(msgEvent("A", "How it works", "m2", "HOW"));
  eq(qr.kind, "payload");
  eq((qr as { payload: string }).payload, "HOW");
  for (const p of ["GET_STARTED", "BORROW_START", "VOUCH_START", "HOW", "HUMAN", "MY_LOAN"]) {
    const r = routeEvent(postbackEvent("A", p));
    eq(r.kind, "payload", p);
  }
  const gs = routeEvent(postbackEvent("A", "GET_STARTED", "Get Started", "vouch_top"));
  eq((gs as { ref?: string }).ref, "vouch_top");
  eq(routeEvent({ sender: { id: "A" }, referral: { ref: "site_hero", source: "SHORTLINK", type: "OPEN_THREAD" } }), {
    kind: "referral",
    psid: "A",
    ref: "site_hero",
  });
  eq(routeEvent({ sender: { id: "A" }, message: { is_echo: true, text: "x" } }).kind, "ignore");
  eq(routeEvent({ sender: { id: "A" }, read: { watermark: 1 } }).kind, "ignore");
  eq(routeEvent({ sender: { id: "A" }, message: { mid: "m", attachments: [{ type: "image" }] } }).kind, "attachment");
  eq(routeEvent({ message: { text: "x" } }).kind, "ignore");
  eq(cleanRef("bad ref<script>"), undefined);
  eq(cleanRef("link_abc=="), "link_abc==");
  eq(eventsOf({ object: "instagram", entry: [] }).length, 0);
});

Deno.test("routing: handoff phrases (EN/Tagalog) and redaction", () => {
  for (const t of ["I want to talk to a real person", "Gusto ko ng tao", "kausapin ang staff", "I will call my lawyer", "Scam kayo", "may reklamo ako", "a collector harassed me"]) {
    assert(wantsHuman(t), t);
  }
  for (const t of ["How does it work?", "Are you a bot?", "Magkano ang puwede?", "I need cash for school"]) {
    assert(!wantsHuman(t), t);
  }
  eq(redact("my gcash is 0917 123 4567"), "my gcash is [number removed]");
  eq(redact("+639171234567 po"), "[number removed] po");
  assert(!/482913/.test(redact("OTP is 482913")));
});

// ---------------- Guardrails ----------------

Deno.test("guardrails: credential words, approval promises, rates, unknown pesos", () => {
  eq(checkReply("Please send me your MPIN so I can check."), ["credential"]);
  eq(checkReply("Just reply with the OTP you received."), ["credential"]);
  assert(checkReply("You have guaranteed approval!").includes("approval_promise"));
  assert(checkReply("Don't worry, you'll definitely be approved.").includes("approval_promise"));
  assert(checkReply("Siguradong ma-aprubahan ka!").includes("approval_promise"));
  assert(checkReply("The interest is 5% per month.").includes("rate"));
  assert(checkReply("Mga 3 porsiyento lang ang tubo.").includes("rate"));
  assert(checkReply("The fee is ₱250.").includes("unknown_amount"));
  assert(checkReply("Total is P5,250 only").includes("unknown_amount"));
  assert(checkReply("about 300 pesos").includes("unknown_amount"));
  assert(checkReply("We've recorded your vouch, thanks!").includes("consent_in_chat"));
  eq(checkReply("First loans go up to ₱5,000 and you pay back in 30 days."), []);
  eq(checkReply("You can pick ₱1,000, ₱2,000, ₱3,000 or ₱5k."), []);
  eq(checkReply("Your fee is ₱250 and the total is ₱5,250.", [5000, 250, 5250]), [], "DB values allowed");
  eq(pesoAmounts("PHP 2,000 and 3k pesos"), [2000, 3000]);
  assert(clamp("a. ".repeat(400), 100).length <= 100);
});

Deno.test("guardrails: violating model reply is replaced with safe fallback + handoff option", () => {
  const store = new FakeStore();
  for (const bad of ["Send your MPIN here", "Reply with your OTP", "You have guaranteed approval", "Interest is only 3%", "Fee is ₱150"]) {
    const t = newTurn(store);
    const out = buildReply(bad, t, false);
    assert(out.violations?.length, bad);
    assert(!out.text.includes(bad), "original text removed");
    assert(out.text.includes("pass you to our team"), "fallback");
    assert(out.quickReplies?.some((q) => q.payload === "HUMAN"), "handoff option");
  }
  const cred = buildReply("What's your MPIN?", newTurn(store), false);
  assert(cred.text.startsWith("Reminder: Arigato will never ask"), "credential warning first");
  const good = buildReply("Up to ₱5,000 for your first loan.", newTurn(store), true);
  assert(!good.violations);
  assert(good.text.startsWith("Hi! I'm Arigato's automated assistant"), "disclosure prefix");
});

// ---------------- Send API shapes ----------------

Deno.test("graph: text + quick replies and button template bodies", async () => {
  const b = messageBody("P", { type: "text", text: "hi", quickReplies: [{ title: "Talk to a person", payload: "HUMAN" }] });
  eq(b, {
    recipient: { id: "P" },
    messaging_type: "RESPONSE",
    message: { text: "hi", quick_replies: [{ content_type: "text", title: "Talk to a person", payload: "HUMAN" }] },
  });
  const t = messageBody("P", { type: "buttons", text: "Go", buttons: [{ type: "web_url", title: "Apply now", url: "https://joinarigato.com/apply.html" }] });
  // deno-lint-ignore no-explicit-any
  const pl = (t.message as any).attachment.payload;
  eq(pl.template_type, "button");
  eq(pl.buttons[0].url, "https://joinarigato.com/apply.html");
  // mocked fetch: URL and body
  const calls: { url: string; body: string }[] = [];
  const s = graphSender({
    token: "PAGE_TOKEN",
    version: "v25.0",
    fetch: (u, init) => {
      calls.push({ url: String(u), body: String(init?.body) });
      return Promise.resolve(new Response("{}"));
    },
  });
  await s.send("P", { type: "text", text: "x" });
  assert(calls[0].url.startsWith("https://graph.facebook.com/v25.0/me/messages?access_token=PAGE_TOKEN"));
  eq(JSON.parse(calls[0].body).messaging_type, "RESPONSE");
});

Deno.test("anthropic client: request shape with mocked fetch", async () => {
  let seen: { url: string; headers: Headers; body: Record<string, unknown> } | undefined;
  const c = anthropicClient({
    apiKey: "sk-test",
    fetch: (u, init) => {
      seen = { url: String(u), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) };
      return Promise.resolve(Response.json({ content: [{ type: "text", text: "hello" }], stop_reason: "end_turn" }));
    },
  });
  const r = await c.create({ model: "claude-haiku-5-5", max_tokens: 10, system: "s", tools: TOOL_DEFS, messages: [{ role: "user", content: "hi" }] });
  eq(r.stop_reason, "end_turn");
  eq(seen!.url, "https://api.anthropic.com/v1/messages");
  eq(seen!.headers.get("x-api-key"), "sk-test");
  eq(seen!.headers.get("anthropic-version"), "2023-06-01");
  eq((seen!.body.tools as unknown[]).length, 6);
  for (const t of TOOL_DEFS) assert(/^[a-zA-Z0-9_-]{1,128}$/.test(t.name) && t.input_schema.type === "object");
});

Deno.test("rest store: PostgREST calls use service key and detect duplicate mid", async () => {
  const urls: string[] = [];
  const s = restStore({
    url: "https://proj.supabase.co",
    serviceKey: "svc",
    fetch: (u, init) => {
      urls.push(`${init?.method ?? "GET"} ${u}`);
      assert(new Headers(init?.headers).get("authorization") === "Bearer svc");
      if (String(u).includes("messenger_messages") && init?.method === "POST") return Promise.resolve(new Response("dup", { status: 409 }));
      return Promise.resolve(Response.json([]));
    },
  });
  eq(await s.addMessage("P", "user", "hi", "m1"), false);
  eq(await s.getThread("P"), null);
  await s.latestRequestFor("u-1");
  assert(urls[2].includes("or=(borrower_id.eq.u-1,guarantor_id.eq.u-1)"));
});

// ---------------- Tool dispatch ----------------

Deno.test("tools: get_my_request unlinked vs linked, DB fee becomes quotable", async () => {
  const store = new FakeStore();
  const t1 = newTurn(store);
  const o1 = JSON.parse((await runTool("get_my_request", {}, t1, store)).content);
  eq(o1.linked, false);
  eq(t1.buttons[0].type, "web_url");

  store.requests.push({
    code: "abcd1234", status: "approved", amount: 5000, purpose: "medical", borrower_first_name: "Ana",
    guarantor_first_name: "Rose", fee: 250, total_due: 5250, due_at: "2027-01-06T00:00:00Z",
    expires_at: "2026-12-10T00:00:00Z", created_at: "2026-12-07T00:00:00Z", borrower_id: "u-1", guarantor_id: "u-2",
  });
  const t2 = newTurn(store, "u-1");
  const o2 = JSON.parse((await runTool("get_my_request", {}, t2, store)).content);
  eq(o2.request.role, "borrower");
  eq(o2.request.total_due, 5250);
  assert(!("gcash_number" in o2.request), "no GCash number leaves the DB");
  const out = buildReply("Approved ✓ Fee ₱250, total ₱5,250, due 2027-01-06.", t2, false);
  assert(!out.violations, "DB numbers allowed");
  const t3 = newTurn(store, "u-2");
  eq(JSON.parse((await runTool("get_my_request", {}, t3, store)).content).request.role, "guarantor");
});

Deno.test("tools: apply button prefill validates amount/purpose", async () => {
  const store = new FakeStore();
  const t = newTurn(store);
  await runTool("send_apply_button", { amount: 3000, purpose: "school" }, t, store);
  eq((t.buttons[0] as { url: string }).url, "https://joinarigato.com/apply.html?amount=3000&purpose=school");
  const t2 = newTurn(store);
  await runTool("send_apply_button", { amount: 7000, purpose: "casino" }, t2, store);
  eq((t2.buttons[0] as { url: string }).url, "https://joinarigato.com/apply.html");
});

Deno.test("tools: vouch info, payment QR stub, FAQ, handoff, unknown tool", async () => {
  const store = new FakeStore();
  store.previews.set("abcd1234", { borrower_first_name: "Ana", amount: 2000, purpose: "school", guarantor_first_name: "Rose", status: "waiting", expired: false });
  const t = newTurn(store);
  const v = JSON.parse((await runTool("send_vouch_info", { code: "ABCD1234" }, t, store)).content);
  eq(v.found, true);
  eq((t.buttons[0] as { url: string }).url, "https://joinarigato.com/v.html?c=abcd1234");
  const t0 = newTurn(store);
  await runTool("send_vouch_info", {}, t0, store);
  eq((t0.buttons[0] as { url: string }).url, "https://joinarigato.com/vouch.html");

  const q = JSON.parse((await runTool("send_payment_qr", {}, t, store)).content);
  eq(q.available, false);
  eq(t.quickReplies[0].payload, "HUMAN");

  const f = await runTool("answer_from_faq", { topic: "cost" }, t, store);
  assert(f.content.includes("before any money is sent"));
  assert((await runTool("answer_from_faq", { topic: "nope" }, t, store)).isError);
  assert((await runTool("nope", {}, t, store)).isError);

  await store.createThread("P1");
  const th = newTurn(store);
  await runTool("handoff_to_human", { reason: "upset" }, th, store);
  eq(store.threads.get("P1")!.handoff, true);
  eq(store.handoffs[0].reason, "upset");
});

// ---------------- End-to-end through the webhook ----------------

Deno.test("e2e: Get Started sends disclosure + 4 starters without calling the model", async () => {
  const model = new ScriptedModel([]);
  const d = deps(model);
  const res = await post(d, webhook(postbackEvent("P1", "GET_STARTED", "Get Started", "borrow_top")));
  eq(res.status, 200);
  eq(model.calls.length, 0);
  const out = d.sender.sent[0].out;
  assert(out.text.includes("automated assistant"));
  eq(out.quickReplies?.map((q) => q.payload), ["BORROW_START", "VOUCH_START", "HOW", "HUMAN"]);
  eq(d.store.threads.get("P1")!.last_ref, "borrow_top");
});

Deno.test("e2e: text -> tool use -> button reply; disclosure only on first reply", async () => {
  const model = new ScriptedModel([
    toolCall("send_apply_button", { amount: 2000, purpose: "bills" }),
    text("Sure! Tap below to apply for ₱2,000 for bills."),
    text("You pay it back in 30 days."),
  ]);
  const d = deps(model);
  await post(d, webhook(msgEvent("P1", "need 2000 for bills")));
  const first = d.sender.sent[0].out;
  eq(first.type, "buttons");
  assert(first.text.startsWith("Hi! I'm Arigato's automated assistant"));
  // second model call carried the tool_result right after the tool_use
  const second = model.calls[1].messages;
  const lastMsg = second[second.length - 1];
  eq(lastMsg.role, "user");
  eq((lastMsg.content as { type: string; tool_use_id: string }[])[0].type, "tool_result");
  eq((lastMsg.content as { tool_use_id: string }[])[0].tool_use_id, "toolu_send_apply_button");
  eq(model.calls[0].model, "claude-haiku-5-5");
  assert(model.calls[0].system.includes("Never state a fee"));

  await post(d, webhook(msgEvent("P1", "how long to pay?")));
  const secondOut = d.sender.sent[1].out;
  assert(!secondOut.text.includes("automated assistant"), "no repeat disclosure");
  eq(d.store.messages.filter((m) => m.role === "assistant").length, 2);
});

Deno.test("e2e: model breaking a rule is replaced before sending", async () => {
  const d = deps(new ScriptedModel([text("Don't worry, guaranteed approval! Just send me your OTP.")]));
  await post(d, webhook(msgEvent("P1", "will I get approved?")));
  const out = d.sender.sent[0].out;
  assert(!/guaranteed|OTP is|send me/i.test(out.text));
  assert(out.text.includes("never ask for your GCash MPIN"));
  assert(out.quickReplies?.some((q) => q.payload === "HUMAN"));
});

Deno.test("e2e: handoff pauses the AI; later messages are stored but not answered", async () => {
  const model = new ScriptedModel([toolCall("handoff_to_human", { reason: "angry about collections" })]);
  const d = deps(model);
  await post(d, webhook(msgEvent("P1", "this is ridiculous, stop messaging my tita")));
  eq(d.store.threads.get("P1")!.handoff, true);
  eq(d.store.handoffs.length, 1);
  assert(d.sender.sent[0].out.text.includes("passed this to our team"));
  await post(d, webhook(msgEvent("P1", "hello?")));
  eq(d.sender.sent.length, 1, "AI stays quiet");
  eq(model.calls.length, 1);
  eq(d.store.messages.filter((m) => m.role === "user").length, 2);
});

Deno.test("e2e: 'talk to a person' and HUMAN payload hand off without the model", async () => {
  const model = new ScriptedModel([]);
  const d = deps(model);
  await post(d, webhook(msgEvent("P1", "Gusto ko ng tao po")));
  eq(model.calls.length, 0);
  eq(d.store.handoffs.length, 1);
  assert(d.sender.sent[0].out.text.includes("ipinasa ko na sa team"), "Tagalog holding message");
  const d2 = deps(model);
  await post(d2, webhook(postbackEvent("P2", "HUMAN", "Talk to a person")));
  eq(d2.store.handoffs.length, 1);
});

Deno.test("e2e: duplicate webhook delivery (same mid) is answered once", async () => {
  const model = new ScriptedModel([text("Hi there.")]);
  const d = deps(model);
  const ev = msgEvent("P1", "hello", "m_same");
  await post(d, webhook(ev));
  await post(d, webhook(ev));
  eq(d.sender.sent.length, 1);
  eq(model.calls.length, 1);
});

Deno.test("e2e: link_ ref on Get Started links the chat; GCash number is redacted before storage/model", async () => {
  const store = new FakeStore();
  store.tokens.set("tok123", "u-9");
  const model = new ScriptedModel([text("Got it.")]);
  const d = deps(model, store);
  await post(d, webhook(postbackEvent("P9", "GET_STARTED", "Get Started", "link_tok123")));
  eq(store.threads.get("P9")!.user_id, "u-9");
  assert(d.sender.sent[0].out.text.includes("linked"));
  await post(d, webhook(msgEvent("P9", "my gcash is 09171234567")));
  assert(!JSON.stringify(model.calls).includes("09171234567"));
  assert(!store.messages.some((m) => m.text.includes("09171234567")));
});

Deno.test("e2e: model/API failure sends an honest error with a person option", async () => {
  const d = deps(new ScriptedModel([]));
  await post(d, webhook(msgEvent("P1", "hello")));
  const out = d.sender.sent[0].out;
  assert(out.text.includes("something went wrong"));
  assert(out.quickReplies?.some((q) => q.payload === "HUMAN"));
});

Deno.test("e2e: background mode returns 200 before work finishes", async () => {
  let pending: Promise<unknown> | undefined;
  const d = deps(new ScriptedModel([text("Hi.")]));
  d.background = (p) => (pending = p);
  const res = await post(d, webhook(msgEvent("P1", "hi")));
  eq(res.status, 200);
  await pending;
  eq(d.sender.sent.length, 1);
});
