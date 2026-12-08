# Family credit line — spec

> **Positioning (Peter, 7 Dec 2026):** borrower-first stays the main flow. The borrower picks the amount, then the OFW is asked to vouch, and the vouch screen leads with why to say yes: the family gets cash today, you send nothing, you only pay if they don't, you see every loan. The credit line is offered only AFTER an OFW's first vouch ("Next time, let Mama skip the wait: pre-approve her up to ₱5,000"). It is not a cold sign-up product. "Repay from your next padala" waits for Philippine counsel. No Singapore counsel for now (too small); pilot starts with OFW professionals, not domestic helpers.


Branch `credit-line`. Status: built and tested against a mock backend. Not linked from the live site. Not live until Supabase exists and a lawyer clears the standing guarantee.

## The call

Flip the order. Today the borrower asks, then chases the OFW for a vouch. That chase is the slowest step and it happens mid-emergency. With a credit line, the OFW sets it up once, in calm time: "Mama and Jun can each draw up to ₱5,000. Tell me when they do." When the emergency hits, the family member draws in one tap. The OFW is told, and only asked for a tap above an amount they choose.

Three things change:
1. **Speed.** The OFW drops out of the critical path for small draws. The only wait left is our payout step.
2. **Acquisition.** OFWs become the channel. One OFW in Singapore brings up to 3 borrowers, already vouched for.
3. **Data.** We learn who backs whom before anyone borrows. Set-up-but-never-drawn lines are a demand signal we don't have today.

The existing request-and-vouch flow (`apply.html`, `v.html`) stays as it is. Both flows share the 3-person backing limit.

## Five decisions (recommendation first)

| # | Decision | Recommendation | Trade-off |
|---|---|---|---|
| 1 | OFW one-tap confirm threshold | **Default: ask above ₱2,000.** ₱1,000 and ₱2,000 go out with no OFW tap. ₱3,000 and ₱5,000 wait for OK (24h, then they expire). OFW can switch to "every time" or "never". | Lower = safer, slower; that's the old flow again. Higher = fast, but a stolen family account can take ₱5,000 with no human check. ₱2,000 keeps worst-case unconfirmed loss per line at ₱2,000. |
| 2 | Standing consent | **Explicit, versioned, re-shown.** Checkbox with plain wording at setup, stored with the exact text version. Re-recorded on any limit raise. Lapses after 180 days (lines stop lending until the OFW taps Re-confirm; button shows from day 150). Wording visible on the dashboard at all times. | More friction for OFWs. Without it, a guarantee signed once and forgotten is weak legally and in front of a regulator. |
| 3 | Ending a line | **Pause and End stop new draws only.** A loan already sent stays backed. A draw waiting for OK or queued but not sent is cancelled. | If ending also cancelled backing for sent loans, every guarantee becomes optional the day it's needed. |
| 4 | Fraud gate | **No draw until ops verifies the OFW** (`ofw_profiles.verified_at`). The OFW sees the member's GCash account name ("Maria Santos") on accept and can end the line if wrong. One GCash number per live line. | Adds an ops step before first draw. Without it, one person with two Facebook accounts can be their own "OFW". |
| 5 | Showing the total | **Keep the promise: you see the total before money is sent.** If `fee_schedule` is filled, the total shows on the draw screen and the loan goes straight to payout. If it's empty (today), we message the total on Messenger and send after a yes. | Until the team fixes prices, "cash in minutes" is really "cash after one Messenger yes". Filling `fee_schedule` is the unlock. |

## User flows

### 1. OFW sets up the line — `family.html`
1. Sign in with Facebook or Google.
2. First name. Add 1–3 people: first name + limit (₱1,000 / ₱2,000 / ₱3,000 / ₱5,000). Choose when to be asked first (above ₱2,000 recommended / every time / never).
3. Check screen: list of people and limits, the consent text, checkbox ("I work in Singapore, I know each person above, and I agree", plus Terms/Privacy).
4. One invite link per person, with Messenger / WhatsApp / Viber / Copy. Links last 14 days.

### 2. Family member accepts — `join.html?c=CODE`
1. Before sign-in: "Rose set aside up to ₱5,000 for you." Three bullets: it's a loan you repay in 30 days; Rose is told every time; you see the total before money is sent.
2. Sign in. Enter GCash number (09XXXXXXXXX) and GCash name. Checkbox: each draw is a loan I pay back; my relative is told about every loan.
3. Done → link to `draw.html`.

The OFW gets a "line accepted" notice with the GCash name.

### 3. Family member draws — `draw.html`
1. Pick amount (only amounts within the limit can be picked) and purpose.
2. The screen says what happens: total (if priced) or "we show you the total first"; whether the OFW must tap OK for this amount.
3. Checkbox "this is a loan I pay back by the due date" → **Borrow now**.
4. Status page: waiting for OK / received / sent with due date / late / declined / expired / stopped. Declined or expired shows "Borrow a different amount".

### 4. OFW is notified
Every draw writes a row to `notifications` (outbox). The Messenger bot (Joy) sends it. Kinds: `line_accepted`, `draw_requested`, `draw_needs_ok`, `draw_ok`, `draw_declined`, `draw_sent`, `draw_repaid`, `draw_late`, `line_paused`, `line_active`, `line_revoked`. The web page can't push messages; the bot has to drain this table. Above-threshold draws show on the OFW dashboard with **OK, send it** / **Not now**. The bot message should deep-link to `family.html`.

### 5. Repayment
Unchanged from the pilot: 30-day term from the day money is sent (`due_at = sent_at + 30 days`). Ops marks sent / repaid / late with `ops_draw_status()`. Late → the OFW is notified, the member's tier drops by one, and at tier 0 the member can't draw until ops resets it. Collection from the OFW stays a human Messenger conversation in the pilot.

### 6. OFW manages the line — `family.html` dashboard
Per person: limit, status, GCash name, ask-first setting, date agreed, the open draw. Buttons: Pause / Resume, Change limit (raising needs the consent tick again), End (confirm dialog), Send link again (unaccepted invites), Re-confirm (after day 150). "+ Add someone" while under 3.

## Rules (enforced in SQL, not only in the browser)

- First draw max ₱5,000. Limits ₱1,000–₱5,000. Tiers above 1 are not priced yet, so tier 1 = ₱5,000 max.
- 30-day term.
- A guarantor backs at most 3 people at once, counted across **both** flows: vouched requests plus open draws. `decide()` now uses the same count.
- Max 3 live lines per OFW. One live line per family member. One live line per GCash number.
- One open draw per line.
- OFW and member can't be the same account.
- Singapore only: `ofw_profiles.country` and `requests.guarantor_country` both check `'SG'`.
- A late repayment drops a tier.
- Above the OFW's threshold: the draw waits for the OFW's tap, max 24 hours.
- No draw if: line paused or ended, OFW not verified, consent older than 180 days, or the OFW is already backing 3 others.

## Risk

**Fraud: borrower invents an OFW.** In this flow the OFW starts it, but a fraudster can still play both roles with two accounts. Controls:
- Ops verification of the OFW before any draw.
- Same-account block.
- GCash name shown to the OFW.
- One GCash number per live line.

Open: what ops checks to verify an OFW (see questions).

**Account takeover.** Someone gets the invite link or the member's Facebook. Controls:
- The OFW sees the GCash name on accept.
- A tap is required above ₱2,000.
- Every draw is notified.
- One open draw per line.

Worst case without a tap is ₱2,000 per line, the default threshold.

**Concentration.** One OFW can back up to 3 people at ₱5,000 each, so ₱15,000 of exposure sits on one person's willingness to pay. The 3-person cap is shared across both flows, so it can't be doubled. Watch for one OFW whose 3 lines all draw in the same week.

**Consent.**
- Explicit: a checkbox plus the exact wording, stored in `consent_texts`, versioned and referenced on every line.
- Revocable: Pause and End are one tap.
- Re-shown: on the dashboard, on every limit raise, at 180 days, and in every draw notice.

Members also consent to the OFW being told.

**Privacy.** The OFW sees the member's first name, GCash *name*, amounts and purposes. The OFW never sees the GCash number. Members see the OFW's first name only. The purpose reaching the OFW should be disclosed. The join-page checkbox covers "told about every loan"; Privacy Policy needs a line on this before launch.

## What it changes in the business

- **Acquisition:** the OFW invite link becomes the main growth loop. Measure invites sent → accepted → first draw. No numbers yet; nothing is live.
- **Speed:** drop the OFW from the path for draws up to ₱2,000. The remaining bottleneck is pricing on screen (decision 5) and payout ops.
- **Data:** standing lines that never draw show latent demand and who trusts whom. The `notifications` table is also a log of every OFW touchpoint.

## Regulatory and legal notes (sources opened)

- Philippine Civil Code Art. 2053 allows a guaranty for future debts whose amount isn't known yet, but "there can be no claim against the guarantor until the debt is liquidated" ([batasnatin.com, continuing guaranty](https://batasnatin.com/law-library/civil-law/obligations-and-contracts/766-continuing-guaranty-or-suretyship.html)). That supports the model in principle. A lawyer has to confirm it for a click-through consent from someone outside the Philippines.
- SEC MC No. 14, s. 2025 caps unsecured loans up to ₱10,000 with terms up to four months from lending and financing companies. The caps are 12% EIR per month, 6% nominal per month, 5% per month on late payments, and a total cost cap of 100% of principal. They apply to loans from 1 April 2026 ([Manila Bulletin, 11 Dec 2025](https://mb.com.ph/2025/12/11/sec-caps-interest-rates-on-small-loans-at-12-monthly)). Any `fee_schedule` we fill must fit inside these caps.

## Where it would be linked (not done)

- Homepage `index.html`: under "Working abroad? Vouch for family →", add "Set aside emergency cash for family →" to `family.html`.
- `vouch.html`: at the end, "Want to skip this next time? Set up a credit line."
- `v.html` thank-you step (`g3`): the same offer, right after a vouch. That's the highest-intent moment.
- Bot: send `draw.html` to members after accept, and `family.html` to OFWs in every draw notice.

## Open questions

**Lawyer**
1. Is a standing, revocable guarantee given by click-through from Singapore enforceable in PH? Is it a guaranty or a suretyship? Does it need a signed document or e-signature?
2. Can the OFW be pursued from the Philippines in practice, or only by agreement?
3. Do the web draw page and invite links make Arigato an "online lending platform" that needs separate SEC registration?
4. Any BSP or SEC limit on a pilot lending before the lending company is registered? What exactly can the pilot do today?
5. Does showing purpose and amount to the OFW need explicit Data Privacy Act consent beyond our checkbox?

**Peter / Joy / Jonathan**
1. Prices: fill `fee_schedule` (per amount) within the SEC caps above. Until then, every draw waits for a Messenger yes.
2. How do we verify an OFW is really working in Singapore? Who does it (Jonathan?), and how fast?
3. Default ask-first threshold: ₱2,000 OK?
4. Who runs payouts and marks sent / repaid / late, and what is the target time from "Borrow now" to GCash?
5. Tiers above ₱5,000: when, and at what limits?
6. Should the OFW see the purpose? Today they do.

## Files

- `supabase/schema.sql`: appended the credit-line section. Re-runnable (tested twice on Postgres 16 with Supabase-style auth stubs). Policies on `requests` made idempotent; `decide()` now counts draws too.
- `family.html`, `join.html`, `draw.html`, `credit.js`: new.
- `site.css`: small appended section. It also fixes `.prog[hidden]` and underlined `a.secondary`, which affected the existing flow too.
- `screens/`: 4 phone screenshots from the test run.

Ops-only SQL functions (service role): `ops_verify_ofw(user_id)` and `ops_draw_status(draw_id, 'sent'|'repaid'|'late'|'cancelled')`.
