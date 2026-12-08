# Arigato Messenger assistant: setup

One Claude-powered assistant answers whatever people type to facebook.com/joinarigato (English, Tagalog, Taglish) and can take a few safe actions: look up their request, show an Apply button, explain vouching, hand the chat to Joy.

It never vouches, accepts a loan or sends money in chat. Those happen only when the person taps the button on the website ("I vouch", "I understand this is a loan I pay back", accept).

Code: `supabase/functions/messenger/`. Tests: `deno test supabase/functions/messenger/`.

---

## What Peter and Joy need to provide

| Item | Who | Where it goes |
|---|---|---|
| Supabase project (URL + anon key) | Peter | `config.js` (anon key is public by design) |
| Supabase service role key | automatic | Supabase gives it to Edge Functions as `SUPABASE_SERVICE_ROLE_KEY`; never put it in the website |
| Meta app (type Business) with Messenger added | Peter | developers.facebook.com |
| App Secret | Peter | secret `META_APP_SECRET` |
| Page access token for facebook.com/joinarigato | Joy (Page admin) or Peter | secret `META_PAGE_ACCESS_TOKEN` |
| Page ID | Joy | used in the curl commands below |
| A verify token you make up (any long random string) | Peter | secret `META_VERIFY_TOKEN` and the Meta webhook form |
| Anthropic API key | Peter | secret `ANTHROPIC_API_KEY` |
| Model (optional) | Peter | secret `ANTHROPIC_MODEL`, default `claude-haiku-4-5` |
| Graph API version (optional) | | secret `GRAPH_VERSION`, default `v25.0` |
| Anthropic API version header (optional) | | secret `ANTHROPIC_VERSION`, default `2023-06-01` |

---

## Step by step

### 1. Supabase

1. supabase.com → New project. Region: Singapore is closest to both Manila and Singapore.
2. SQL Editor → New query → paste all of `supabase/schema.sql` → Run.
   If you already ran an older copy of that file, run only the part from `-- Cost of an approved loan` to the end.
3. Settings → API: copy the Project URL and anon key into `config.js`.

### 2. Deploy the function

On a computer with the Supabase CLI (`npm i -g supabase` or `brew install supabase/tap/supabase`):

```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase functions deploy messenger --no-verify-jwt
```

`--no-verify-jwt` is needed because Meta can't send a Supabase login token. The function checks Meta's `X-Hub-Signature-256` signature on every request instead, and rejects anything unsigned.

### 3. Secrets

```bash
supabase secrets set \
  META_APP_SECRET=xxxx \
  META_VERIFY_TOKEN=make-up-a-long-random-string \
  META_PAGE_ACCESS_TOKEN=xxxx \
  ANTHROPIC_API_KEY=sk-ant-xxxx \
  ANTHROPIC_MODEL=claude-haiku-4-5
```

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are already set for Edge Functions by Supabase.

### 4. Meta app and webhook

1. developers.facebook.com → My Apps → Create app → Business. Add the **Messenger** product.
2. Messenger → Settings → Access tokens: connect the joinarigato Page, generate a Page access token (step 3 secret).
3. Messenger → Settings → Webhooks:
   - Callback URL: `https://YOUR_PROJECT_REF.supabase.co/functions/v1/messenger`
   - Verify token: the same string as `META_VERIFY_TOKEN`
   - Click Verify and save. (The function answers Meta's check with `hub.challenge`.)
4. Subscribe the Page to the three fields:

```bash
curl -X POST "https://graph.facebook.com/v25.0/PAGE_ID/subscribed_apps" \
  -d "subscribed_fields=messages,messaging_postbacks,messaging_referrals" \
  -d "access_token=PAGE_ACCESS_TOKEN"
```

### 5. Greeting, Get Started, persistent menu

Meta allows at most 10 profile updates per 10 minutes per Page. Greeting is short (keep under 160 characters).

```bash
curl -X POST "https://graph.facebook.com/v25.0/me/messenger_profile?access_token=PAGE_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "get_started": { "payload": "GET_STARTED" },
    "greeting": [
      { "locale": "default", "text": "Hi {{user_first_name}}! Emergency cash for family in the Philippines, backed by a relative in Singapore. Invite-only pilot." }
    ],
    "persistent_menu": [
      {
        "locale": "default",
        "composer_input_disabled": false,
        "call_to_actions": [
          { "type": "postback", "title": "Apply for cash", "payload": "BORROW_START" },
          { "type": "postback", "title": "Vouch for family", "payload": "VOUCH_START" },
          { "type": "postback", "title": "My loan", "payload": "MY_LOAN" },
          { "type": "web_url", "title": "How it works", "url": "https://joinarigato.com/borrow", "webview_height_ratio": "full" },
          { "type": "postback", "title": "Talk to a person", "payload": "HUMAN" }
        ]
      }
    ]
  }'
```

Tapping Get Started sends the automated-assistant disclosure plus the 4 starters as quick replies: **I need cash / Vouch for family / How it works / Talk to a person** (payloads `BORROW_START`, `VOUCH_START`, `HOW`, `HUMAN`).

**Ice breakers (optional, read first).** Meta's Ice Breakers page says Ice Breakers and the Get Started button are incompatible and one takes precedence, and the Persistent Menu page says the menu needs Get Started. So the setup above uses Get Started + quick replies. If you still want the 4 starters as ice breakers, this is the format Meta's page marks as current; set it, open a fresh chat from a test account, and check that the menu still shows:

```bash
curl -X POST "https://graph.facebook.com/v25.0/me/messenger_profile?access_token=PAGE_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "ice_breakers": [ { "locale": "default", "call_to_actions": [
        { "question": "I need cash", "payload": "BORROW_START" },
        { "question": "Family asked me to vouch", "payload": "VOUCH_START" },
        { "question": "How does it work?", "payload": "HOW" },
        { "question": "Talk to a person", "payload": "HUMAN" } ] } ] }'
```

The function handles those payloads the same way wherever they come from.

### 6. Test before going public

Until App Review is approved, only people with a role on the Meta app (admin, developer, tester) get replies. Add Joy and a few testers under App roles, then message the Page from their accounts.

---

## Joy's daily routine

**When someone asks for a person** (or is upset, or raises anything legal or a collections dispute), the assistant:
1. sends a holding message,
2. stops answering that person,
3. adds a row to `messenger_handoffs` in Supabase.

Joy:
1. Supabase → Table Editor → `messenger_handoffs`, rows where `resolved_at` is empty. (The Page inbox in Meta Business Suite also shows the chat as usual.)
2. Reply from the Page inbox in Meta Business Suite.
3. When done, run in the SQL Editor (replace PSID):

```sql
update messenger_threads set handoff = false where psid = 'PSID';
update messenger_handoffs set resolved_at = now(), resolved_by = 'Joy' where psid = 'PSID' and resolved_at is null;
```

There is no push alert yet; the row is the notification. Business Suite's own new-message alerts still reach Joy.

**When approving a request:** fill `fee`, `total_due` and `due_at` on that row in `requests`. The assistant only ever quotes a fee or total from those columns. If they're empty it says the team shows the exact total before any money is sent.

**Linking a chat to an account:** the "Questions? Message us" button on the apply status page now carries a one-time code (`?ref=link_...`, valid 30 minutes). When the person taps it, their Messenger chat is linked and "My loan" works. Without it, the assistant tells them to open their status page and tap that button.

---

## What the assistant will and won't do

- Says it's an automated assistant in its first reply, and again after 24 hours of silence.
- At most about 3 short sentences, plus buttons.
- Never: promises approval; states a fee, rate or percentage not in the database; asks for MPIN, OTP, passwords or GCash numbers; treats chat words as consent.
- Every reply is checked in code before sending. If it mentions MPIN/OTP/passwords, "guaranteed" approval, a percentage, a peso amount not published on the site or not in the database, or says it "recorded your vouch", it's replaced with a safe line and a "Talk to a person" button.
- GCash and phone numbers people type are removed before anything is stored or sent to the model.
- Only replies to a message the person just sent (`messaging_type: RESPONSE`). It never messages anyone first.
- Paying back in Messenger: says honestly it isn't available yet and offers a person.

---

## What needs Meta App Review

- **`pages_messaging` with Advanced Access**: needed before the assistant can reply to people who aren't app admins, developers or testers. Meta's Webhooks page says standard access only covers people with a role on the app.
- **`pages_manage_metadata`**: used to subscribe the Page to webhooks.
- Reviewers need a way in: the app review page says to give them a trigger phrase or login. Tell them to tap Get Started and then "I need cash", and send a short screencast.
- The Page must be published, and the webhook must answer within 20 seconds (App Review page). It answers in milliseconds and does the AI work in the background.
- Meta may also ask for Business Verification. The pages I opened didn't confirm it either way, so allow time for it.
- After launch, subscribe to `messaging_policy_enforcement` too (App Review page recommends it) so policy warnings reach you.

---

## Monthly cost: ESTIMATE ONLY

Assumptions: 1,000 conversations a month, 6 messages each, so about 6,000 replies. With tool calls, about 9,000 model calls at about 2,500 input tokens (prompt + tools are about 1,450) and 150 output tokens each.

| Item | Estimate | Source checked 7 Dec 2026 |
|---|---|---|
| Claude Haiku 4.5 (default): $1 / M input, $5 / M output | about $27 + $7 = **about $34** | claude.com/pricing |
| Claude Haiku 5.5 (listed there as current, `claude-haiku-5-5`): $0.10 / M input, $0.50 / M output | **about $3.50** | claude.com/pricing, platform.claude.com models overview |
| Supabase Free: $0, 500,000 function calls, but projects pause after 1 week of inactivity | $0 | supabase.com/pricing |
| Supabase Pro: from $25, 2M function calls, never pauses | **$25** (recommended for a live lender) | supabase.com/pricing |
| Messenger Send API | I didn't find a per-message price on the Meta pages I opened | |

Rough total: **about $30 to $60 a month** at 1,000 conversations. The model cost scales with volume.

Haiku 5.5 is listed as current and costs about a tenth as much as 4.5. To switch: `supabase secrets set ANTHROPIC_MODEL=claude-haiku-5-5`. Re-run a few test chats first.

---

## Docs this was built against (opened 7 Dec 2026)

- Anthropic: platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools, …/handle-tool-calls, /api/messages, /api/versioning, /about-claude/models/overview
- Meta: developers.facebook.com/docs/messenger-platform/webhooks, /reference/send-api, /send-messages/quick-replies, /send-messages/template/button, /send-messages/persistent-menu, /reference/messenger-profile-api (and /ice-breakers), /reference/webhook-events/messaging_referrals, /policy/policy-overview, /app-review, developers.facebook.com/devpolicy
- Supabase: supabase.com/docs/guides/functions/background-tasks, /limits, /function-configuration, supabase.com/pricing
