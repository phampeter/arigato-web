// Messenger Send API helpers. Every send here is messaging_type RESPONSE: this
// function only ever answers a message the person just sent (24-hour window).

export type QuickReply = { title: string; payload: string };
export type UrlButton = { type: "web_url"; title: string; url: string };
export type PostbackButton = { type: "postback"; title: string; payload: string };
export type Button = UrlButton | PostbackButton;

/** One outgoing bubble. */
export type Outgoing =
  | { type: "text"; text: string; quickReplies?: QuickReply[] }
  | { type: "buttons"; text: string; buttons: Button[]; quickReplies?: QuickReply[] };

export const QR = {
  borrow: (tl: boolean): QuickReply => ({ title: tl ? "Kailangan ko ng pera" : "I need cash", payload: "BORROW_START" }),
  vouch: (tl: boolean): QuickReply => ({ title: tl ? "Mag-vouch" : "Vouch for family", payload: "VOUCH_START" }),
  how: (tl: boolean): QuickReply => ({ title: tl ? "Paano ito gumagana" : "How it works", payload: "HOW" }),
  human: (tl: boolean): QuickReply => ({ title: tl ? "Kausapin ang tao" : "Talk to a person", payload: "HUMAN" }),
  myLoan: (tl: boolean): QuickReply => ({ title: tl ? "Ang loan ko" : "My loan", payload: "MY_LOAN" }),
};

export function starters(tl: boolean): QuickReply[] {
  return [QR.borrow(tl), QR.vouch(tl), QR.how(tl), QR.human(tl)];
}

// Limits from the Send API docs: text under 2000 chars, up to 13 quick replies,
// up to 3 template buttons. Titles kept to 20 chars so they never truncate.
function qrJson(q?: QuickReply[]) {
  if (!q?.length) return undefined;
  return q.slice(0, 13).map((x) => ({ content_type: "text", title: x.title.slice(0, 20), payload: x.payload }));
}

export function messageBody(psid: string, out: Outgoing): Record<string, unknown> {
  const quick_replies = qrJson(out.quickReplies);
  const message: Record<string, unknown> = out.type === "text"
    ? { text: out.text.slice(0, 1999) }
    : {
      attachment: {
        type: "template",
        payload: {
          template_type: "button",
          text: out.text.slice(0, 640),
          buttons: out.buttons.slice(0, 3).map((b) => ({ ...b, title: b.title.slice(0, 20) })),
        },
      },
    };
  if (quick_replies) message.quick_replies = quick_replies;
  return { recipient: { id: psid }, messaging_type: "RESPONSE", message };
}

export type Sender = {
  send(psid: string, out: Outgoing): Promise<void>;
  typing(psid: string): Promise<void>;
};

export function graphSender(opts: { token: string; version: string; fetch?: typeof fetch }): Sender {
  const f = opts.fetch ?? fetch;
  const url = `https://graph.facebook.com/${opts.version}/me/messages?access_token=${encodeURIComponent(opts.token)}`;
  async function post(body: unknown) {
    const r = await f(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) {
      const t = await r.text().catch(() => "");
      // Never log the URL: it carries the Page token.
      console.error("send api error", r.status, t.slice(0, 300));
    }
  }
  return {
    send: (psid, out) => post(messageBody(psid, out)),
    typing: (psid) => post({ recipient: { id: psid }, sender_action: "typing_on" }),
  };
}
