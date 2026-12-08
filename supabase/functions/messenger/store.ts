// Data access through Supabase's REST API (PostgREST) with the service role key.
// Kept behind an interface so tests can use an in-memory fake.

export type Thread = {
  psid: string;
  user_id: string | null;
  handoff: boolean;
  handoff_at?: string | null;
  last_ref: string | null;
  disclosed_at: string | null;
  last_inbound_at: string | null;
  created_at?: string;
};

export type StoredMessage = { role: "user" | "assistant"; text: string; created_at?: string };

export type RequestRow = {
  code: string;
  status: string;
  amount: number;
  purpose: string;
  borrower_first_name: string;
  guarantor_first_name: string;
  fee: number | null;
  total_due: number | null;
  due_at: string | null;
  expires_at: string;
  created_at: string;
  borrower_id?: string;
  guarantor_id?: string | null;
};

export type Preview = {
  borrower_first_name: string;
  amount: number;
  purpose: string;
  guarantor_first_name: string;
  status: string;
  expired: boolean;
};

export interface Store {
  getThread(psid: string): Promise<Thread | null>;
  createThread(psid: string, patch?: Partial<Thread>): Promise<Thread>;
  updateThread(psid: string, patch: Partial<Thread>): Promise<void>;
  /** Returns false if this mid was already stored (webhook retry). */
  addMessage(psid: string, role: "user" | "assistant", text: string, mid?: string): Promise<boolean>;
  history(psid: string, limit: number): Promise<StoredMessage[]>;
  addHandoff(psid: string, reason: string, lastMessage?: string): Promise<void>;
  consumeLink(token: string, psid: string): Promise<string | null>;
  latestRequestFor(userId: string): Promise<RequestRow | null>;
  preview(code: string): Promise<Preview | null>;
}

export function restStore(opts: { url: string; serviceKey: string; fetch?: typeof fetch }): Store {
  const f = opts.fetch ?? fetch;
  const base = opts.url.replace(/\/$/, "") + "/rest/v1";
  const h = (extra: Record<string, string> = {}) => ({
    apikey: opts.serviceKey,
    authorization: `Bearer ${opts.serviceKey}`,
    "content-type": "application/json",
    ...extra,
  });
  async function req(path: string, init: RequestInit = {}) {
    const r = await f(base + path, { ...init, headers: { ...h(), ...(init.headers as Record<string, string> ?? {}) } });
    return r;
  }
  async function json<T>(r: Response, what: string): Promise<T> {
    if (!r.ok) throw new Error(`${what} failed: ${r.status} ${(await r.text()).slice(0, 200)}`);
    return await r.json() as T;
  }
  const q = encodeURIComponent;
  const REQ_COLS = "code,status,amount,purpose,borrower_first_name,guarantor_first_name,fee,total_due,due_at,expires_at,created_at,borrower_id,guarantor_id";

  return {
    async getThread(psid) {
      const rows = await json<Thread[]>(await req(`/messenger_threads?psid=eq.${q(psid)}&select=*`), "getThread");
      return rows[0] ?? null;
    },
    async createThread(psid, patch = {}) {
      const r = await req(`/messenger_threads?on_conflict=psid`, {
        method: "POST",
        headers: { prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify({ psid, ...patch }),
      });
      return (await json<Thread[]>(r, "createThread"))[0];
    },
    async updateThread(psid, patch) {
      const r = await req(`/messenger_threads?psid=eq.${q(psid)}`, {
        method: "PATCH",
        headers: { prefer: "return=minimal" },
        body: JSON.stringify(patch),
      });
      if (!r.ok) throw new Error(`updateThread failed: ${r.status}`);
    },
    async addMessage(psid, role, text, mid) {
      const r = await req(`/messenger_messages`, {
        method: "POST",
        headers: { prefer: "return=minimal" },
        body: JSON.stringify({ psid, role, text: text.slice(0, 4000), mid: mid ?? null }),
      });
      if (r.status === 409) return false; // unique mid: already handled
      if (!r.ok) throw new Error(`addMessage failed: ${r.status}`);
      return true;
    },
    async history(psid, limit) {
      const rows = await json<StoredMessage[]>(
        await req(`/messenger_messages?psid=eq.${q(psid)}&select=role,text,created_at&order=created_at.desc,id.desc&limit=${limit}`),
        "history",
      );
      return rows.reverse();
    },
    async addHandoff(psid, reason, lastMessage) {
      const r = await req(`/messenger_handoffs`, {
        method: "POST",
        headers: { prefer: "return=minimal" },
        body: JSON.stringify({ psid, reason: reason.slice(0, 500), last_message: lastMessage?.slice(0, 1000) ?? null }),
      });
      if (!r.ok) throw new Error(`addHandoff failed: ${r.status}`);
    },
    async consumeLink(token, psid) {
      const r = await req(`/rpc/messenger_consume_link`, {
        method: "POST",
        body: JSON.stringify({ p_token: token, p_psid: psid }),
      });
      return await json<string | null>(r, "consumeLink");
    },
    async latestRequestFor(userId) {
      const u = q(userId);
      const rows = await json<RequestRow[]>(
        await req(`/requests?or=(borrower_id.eq.${u},guarantor_id.eq.${u})&select=${REQ_COLS}&order=created_at.desc&limit=1`),
        "latestRequestFor",
      );
      return rows[0] ?? null;
    },
    async preview(code) {
      const rows = await json<Preview[]>(
        await req(`/rpc/request_preview`, { method: "POST", body: JSON.stringify({ p_code: code }) }),
        "preview",
      );
      return rows[0] ?? null;
    },
  };
}
