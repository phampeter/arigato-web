// Minimal Anthropic Messages API client (POST /v1/messages) with tool use.
// Shapes follow platform.claude.com docs: tools[{name,description,input_schema}],
// response content blocks of type "text" / "tool_use", stop_reason "tool_use",
// and tool results sent back as user-role "tool_result" blocks.

export type TextBlock = { type: "text"; text: string };
export type ToolUseBlock = { type: "tool_use"; id: string; name: string; input: Record<string, unknown> };
export type ToolResultBlock = { type: "tool_result"; tool_use_id: string; content: string; is_error?: boolean };
export type ContentBlock = TextBlock | ToolUseBlock | ToolResultBlock;
export type Msg = { role: "user" | "assistant"; content: string | ContentBlock[] };
export type ToolDef = { name: string; description: string; input_schema: Record<string, unknown> };

export type CreateParams = {
  model: string;
  max_tokens: number;
  system: string;
  tools: ToolDef[];
  messages: Msg[];
};
export type CreateResult = { content: ContentBlock[]; stop_reason: string };

export interface ModelClient {
  create(p: CreateParams): Promise<CreateResult>;
}

export function anthropicClient(opts: {
  apiKey: string;
  version?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}): ModelClient {
  const f = opts.fetch ?? fetch;
  return {
    async create(p) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 25_000);
      try {
        const r = await f("https://api.anthropic.com/v1/messages", {
          method: "POST",
          signal: ctrl.signal,
          headers: {
            "x-api-key": opts.apiKey,
            "anthropic-version": opts.version ?? "2023-06-01",
            "content-type": "application/json",
          },
          body: JSON.stringify(p),
        });
        if (!r.ok) throw new Error(`anthropic ${r.status}: ${(await r.text()).slice(0, 300)}`);
        const j = await r.json();
        return { content: j.content ?? [], stop_reason: j.stop_reason ?? "end_turn" };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
