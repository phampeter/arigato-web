// Supabase Edge Function entry point: Arigato's Messenger assistant.
// Deploy: supabase functions deploy messenger --no-verify-jwt
// (Meta can't send a Supabase JWT; requests are checked with X-Hub-Signature-256 instead.)

import { anthropicClient } from "./anthropic.ts";
import { graphSender } from "./graph.ts";
import { handleRequest } from "./handler.ts";
import { restStore } from "./store.ts";

function env(name: string, fallback?: string): string {
  const v = Deno.env.get(name) ?? fallback;
  if (v === undefined || v === "") throw new Error(`Missing secret ${name}`);
  return v;
}

const deps = {
  store: restStore({ url: env("SUPABASE_URL"), serviceKey: env("SUPABASE_SERVICE_ROLE_KEY") }),
  sender: graphSender({ token: env("META_PAGE_ACCESS_TOKEN"), version: env("GRAPH_VERSION", "v25.0") }),
  model: anthropicClient({ apiKey: env("ANTHROPIC_API_KEY"), version: Deno.env.get("ANTHROPIC_VERSION") || undefined }),
  env: {
    appSecret: env("META_APP_SECRET"),
    verifyToken: env("META_VERIFY_TOKEN"),
    model: env("ANTHROPIC_MODEL", "claude-haiku-4-5"),
  },
  // deno-lint-ignore no-explicit-any
  background: (globalThis as any).EdgeRuntime?.waitUntil
    // deno-lint-ignore no-explicit-any
    ? (p: Promise<unknown>) => (globalThis as any).EdgeRuntime.waitUntil(p)
    : undefined,
};

Deno.serve((req) => handleRequest(req, deps));
