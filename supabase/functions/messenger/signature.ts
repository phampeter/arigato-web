// X-Hub-Signature-256 check for Meta webhooks.
// Meta signs the payload with HMAC-SHA256 using the App Secret, header "sha256=<lowercase hex>".
// Meta's docs note the signature is computed over the payload with non-ASCII characters
// escaped as \uXXXX (lowercase hex). We try the raw body first, then that escaped form.

const enc = new TextEncoder();

async function hmacHex(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(body)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Escape every non-ASCII UTF-16 code unit as \uXXXX with lowercase hex. */
export function escapeUnicode(s: string): string {
  return s.replace(/[\u0080-￿]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifySignature(
  rawBody: string,
  header: string | null,
  appSecret: string,
): Promise<boolean> {
  if (!header || !appSecret) return false;
  const m = /^sha256=([0-9a-fA-F]{64})$/.exec(header.trim());
  if (!m) return false;
  const given = m[1].toLowerCase();
  if (safeEqual(await hmacHex(appSecret, rawBody), given)) return true;
  const escaped = escapeUnicode(rawBody);
  if (escaped !== rawBody && safeEqual(await hmacHex(appSecret, escaped), given)) return true;
  return false;
}

/** For tests and tooling: produce the header Meta would send. */
export async function signForTest(rawBody: string, appSecret: string): Promise<string> {
  return "sha256=" + (await hmacHex(appSecret, rawBody));
}
