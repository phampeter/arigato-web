// Tools the model can call. Each one runs here, on the server. Tools that show
// buttons queue them on the turn; the handler sends them after the guardrail check.

import type { ToolDef } from "./anthropic.ts";
import type { Button, QuickReply } from "./graph.ts";
import { QR } from "./graph.ts";
import { FAQ, FAQ_TOPICS, SITE } from "./prompt.ts";
import { PUBLISHED_AMOUNTS } from "./guardrails.ts";
import type { RequestRow, Store, Thread } from "./store.ts";

export const PURPOSES = ["medical", "school", "bills", "family", "other"] as const;

export const TOOL_DEFS: ToolDef[] = [
  {
    name: "get_my_request",
    description:
      "Look up this person's latest Arigato request (as borrower or as the relative who vouched): status, amount, and fee/total/due date only if the team has set them. Use for any question about 'my loan', 'my request', status, due date or how much they owe.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "send_apply_button",
    description:
      "Show a button that opens the apply page on joinarigato.com. Pass amount and purpose only if the person said them and they match the allowed values.",
    input_schema: {
      type: "object",
      properties: {
        amount: { type: "integer", enum: PUBLISHED_AMOUNTS, description: "Peso amount, if the person chose one" },
        purpose: { type: "string", enum: [...PURPOSES], description: "What the money is for, if known" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "send_vouch_info",
    description:
      "For a relative abroad who was asked to vouch. Returns what vouching means and, if they give the 8-character code from their link (v.html?c=CODE), the request's first names and amount plus a button to open it.",
    input_schema: {
      type: "object",
      properties: { code: { type: "string", description: "Code from the vouch link, if they have it" } },
      additionalProperties: false,
    },
  },
  {
    name: "send_payment_qr",
    description: "For someone who wants to pay back a loan. Returns whether paying in Messenger is available.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "handoff_to_human",
    description:
      "Pass the chat to Joy's team and pause the assistant. Use when the person is upset, asks for a person, or raises anything legal, a complaint, a scam, harassment, collections or a dispute about money owed.",
    input_schema: {
      type: "object",
      properties: { reason: { type: "string", description: "One short line for the team" } },
      required: ["reason"],
      additionalProperties: false,
    },
  },
  {
    name: "answer_from_faq",
    description: "Get the official answer text from the Arigato website for a topic.",
    input_schema: {
      type: "object",
      properties: { topic: { type: "string", enum: FAQ_TOPICS } },
      required: ["topic"],
      additionalProperties: false,
    },
  },
];

/** What a turn accumulates while tools run. */
export type Turn = {
  thread: Thread;
  tagalog: boolean;
  lastUserText: string;
  buttons: Button[];
  quickReplies: QuickReply[];
  dbRows: unknown[];
  handedOff: boolean;
};

export type ToolOutcome = { content: string; isError?: boolean };

function isoDate(s: string | null | undefined): string | null {
  return s ? s.slice(0, 10) : null;
}

export function describeRequest(r: RequestRow, userId: string) {
  const role = r.borrower_id === userId ? "borrower" : "guarantor";
  return {
    role,
    status: r.status,
    amount: r.amount,
    purpose: r.purpose,
    borrower_first_name: r.borrower_first_name,
    guarantor_first_name: r.guarantor_first_name,
    fee: r.fee,
    total_due: r.total_due,
    due_date: isoDate(r.due_at),
    vouch_link_expires: r.status === "waiting" ? isoDate(r.expires_at) : null,
    note: r.fee == null || r.total_due == null
      ? "Fee and total are not set yet. Do not state any fee or total; say the team shows them before money is sent."
      : "Fee and total come from the database and may be quoted exactly.",
  };
}

function addButton(t: Turn, b: Button) {
  if (t.buttons.length < 3 && !t.buttons.some((x) => x.type === b.type && "url" in x && "url" in b && x.url === b.url)) {
    t.buttons.push(b);
  }
}

export async function runTool(
  name: string,
  input: Record<string, unknown>,
  t: Turn,
  store: Store,
): Promise<ToolOutcome> {
  const tl = t.tagalog;
  switch (name) {
    case "get_my_request": {
      if (!t.thread.user_id) {
        addButton(t, { type: "web_url", title: tl ? "Buksan ang request" : "Open my request", url: `${SITE}/apply.html` });
        return {
          content: JSON.stringify({
            linked: false,
            say: "This chat isn't linked to a website account yet. They should open the apply page, sign in, and tap 'Questions? Message us' on their status page; that links this chat. A button to the apply page has been added.",
          }),
        };
      }
      const r = await store.latestRequestFor(t.thread.user_id);
      if (!r) return { content: JSON.stringify({ linked: true, request: null, say: "No request found for this account." }) };
      const d = describeRequest(r, t.thread.user_id);
      t.dbRows.push(d);
      return { content: JSON.stringify({ linked: true, request: d }) };
    }

    case "send_apply_button": {
      const params = new URLSearchParams();
      const amount = Number(input.amount);
      if (PUBLISHED_AMOUNTS.includes(amount)) params.set("amount", String(amount));
      const purpose = String(input.purpose ?? "");
      if ((PURPOSES as readonly string[]).includes(purpose)) params.set("purpose", purpose);
      const qs = params.toString();
      addButton(t, { type: "web_url", title: tl ? "Mag-apply" : "Apply now", url: `${SITE}/apply.html${qs ? "?" + qs : ""}` });
      return { content: JSON.stringify({ ok: true, button: "Apply button added", prefilled: Object.fromEntries(params) }) };
    }

    case "send_vouch_info": {
      const code = String(input.code ?? "").trim().toLowerCase();
      if (/^[a-z0-9]{8}$/.test(code)) {
        const p = await store.preview(code);
        if (p) {
          addButton(t, { type: "web_url", title: tl ? "Buksan ang request" : "Open the request", url: `${SITE}/v.html?c=${code}` });
          t.dbRows.push(p);
          return {
            content: JSON.stringify({
              found: true,
              borrower_first_name: p.borrower_first_name,
              amount: p.amount,
              purpose: p.purpose,
              status: p.expired ? "expired" : p.status,
              vouching_means: FAQ.vouching_means,
              say: "They decide on the page by tapping 'I vouch' or 'No thanks'. Chat replies don't count as vouching.",
            }),
          };
        }
        return { content: JSON.stringify({ found: false, say: "That code wasn't found. Ask them to open the exact link their relative sent." }) };
      }
      addButton(t, { type: "web_url", title: tl ? "Paano mag-vouch" : "How vouching works", url: `${SITE}/vouch.html` });
      return {
        content: JSON.stringify({
          vouching_means: FAQ.vouching_means,
          say: "To vouch they need the link their relative in the Philippines sends them (joinarigato.com/v.html?c=...). A guide button has been added.",
        }),
      };
    }

    case "send_payment_qr":
      t.quickReplies = [QR.human(tl)];
      return {
        content: JSON.stringify({
          available: false,
          say: "Paying back in Messenger isn't available yet. Say so honestly and offer to pass them to the team, who will tell them how to pay.",
        }),
      };

    case "handoff_to_human":
      await doHandoff(t, store, String(input.reason ?? "asked for a person"));
      return { content: JSON.stringify({ ok: true, say: "Handed off. The holding message is sent automatically." }) };

    case "answer_from_faq": {
      const topic = String(input.topic ?? "");
      const text = FAQ[topic];
      if (!text) return { content: `Unknown topic. Use one of: ${FAQ_TOPICS.join(", ")}`, isError: true };
      return { content: text };
    }
  }
  return { content: `Unknown tool ${name}`, isError: true };
}

export async function doHandoff(t: Turn, store: Store, reason: string) {
  if (t.handedOff) return;
  await store.updateThread(t.thread.psid, { handoff: true, handoff_at: new Date().toISOString() });
  await store.addHandoff(t.thread.psid, reason, t.lastUserText);
  t.thread.handoff = true;
  t.handedOff = true;
}
