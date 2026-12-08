// In-memory fakes for tests: Store, Sender and a scripted model client.

import type { CreateParams, CreateResult, ModelClient } from "./anthropic.ts";
import type { Outgoing, Sender } from "./graph.ts";
import type { Preview, RequestRow, StoredMessage, Store, Thread } from "./store.ts";

export class FakeStore implements Store {
  threads = new Map<string, Thread>();
  messages: (StoredMessage & { psid: string; mid?: string })[] = [];
  handoffs: { psid: string; reason: string; last_message?: string }[] = [];
  tokens = new Map<string, string>();
  requests: RequestRow[] = [];
  previews = new Map<string, Preview>();

  getThread(psid: string) {
    const t = this.threads.get(psid);
    return Promise.resolve(t ? { ...t } : null);
  }
  createThread(psid: string, patch: Partial<Thread> = {}) {
    const t: Thread = { psid, user_id: null, handoff: false, last_ref: null, disclosed_at: null, last_inbound_at: null, ...patch };
    this.threads.set(psid, t);
    return Promise.resolve({ ...t });
  }
  updateThread(psid: string, patch: Partial<Thread>) {
    const t = this.threads.get(psid);
    if (t) Object.assign(t, patch);
    return Promise.resolve();
  }
  addMessage(psid: string, role: "user" | "assistant", text: string, mid?: string) {
    if (mid && this.messages.some((m) => m.mid === mid)) return Promise.resolve(false);
    this.messages.push({ psid, role, text, mid });
    return Promise.resolve(true);
  }
  history(psid: string, limit: number) {
    return Promise.resolve(this.messages.filter((m) => m.psid === psid).slice(-limit).map(({ role, text }) => ({ role, text })));
  }
  addHandoff(psid: string, reason: string, last_message?: string) {
    this.handoffs.push({ psid, reason, last_message });
    return Promise.resolve();
  }
  consumeLink(token: string, psid: string) {
    const u = this.tokens.get(token);
    if (!u) return Promise.resolve(null);
    this.tokens.delete(token);
    const t = this.threads.get(psid);
    if (t) t.user_id = u;
    return Promise.resolve(u);
  }
  latestRequestFor(userId: string) {
    return Promise.resolve(this.requests.find((r) => r.borrower_id === userId || r.guarantor_id === userId) ?? null);
  }
  preview(code: string) {
    return Promise.resolve(this.previews.get(code) ?? null);
  }
}

export class FakeSender implements Sender {
  sent: { psid: string; out: Outgoing }[] = [];
  typingCount = 0;
  send(psid: string, out: Outgoing) {
    this.sent.push({ psid, out });
    return Promise.resolve();
  }
  typing() {
    this.typingCount++;
    return Promise.resolve();
  }
}

/** Returns scripted responses in order and records every request. */
export class ScriptedModel implements ModelClient {
  calls: CreateParams[] = [];
  constructor(private script: CreateResult[]) {}
  create(p: CreateParams) {
    this.calls.push(structuredClone(p));
    const next = this.script.shift();
    if (!next) return Promise.reject(new Error("no more scripted responses"));
    return Promise.resolve(next);
  }
}

export const text = (t: string): CreateResult => ({ content: [{ type: "text", text: t }], stop_reason: "end_turn" });
export const toolCall = (name: string, input: Record<string, unknown> = {}, id = "toolu_" + name): CreateResult => ({
  content: [{ type: "tool_use", id, name, input }],
  stop_reason: "tool_use",
});

export function msgEvent(psid: string, textBody: string, mid = "m_" + crypto.randomUUID(), quickPayload?: string) {
  return {
    sender: { id: psid },
    recipient: { id: "PAGE" },
    timestamp: Date.now(),
    message: { mid, text: textBody, ...(quickPayload ? { quick_reply: { payload: quickPayload } } : {}) },
  };
}
export function postbackEvent(psid: string, payload: string, title = payload, ref?: string) {
  return {
    sender: { id: psid },
    recipient: { id: "PAGE" },
    timestamp: Date.now(),
    postback: { mid: "pb_" + crypto.randomUUID(), payload, title, ...(ref ? { referral: { ref, source: "SHORTLINK", type: "OPEN_THREAD" } } : {}) },
  };
}
export const webhook = (...messaging: unknown[]) => ({ object: "page", entry: [{ id: "PAGE", time: Date.now(), messaging }] });
