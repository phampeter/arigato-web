# Arigato site PM log

Memory for the site bot (scheduled task). Read first every run.

## Feedback channel
- Since 2026-12-02 feedback comes only through the Google Sheet "Arigato website: feedback and proposals" (tab Requests). Slack is no longer used; the old #arigato-site channel note is retired.

## Run log
- 2026-12-02 (Wed): sheet empty (header only). Not a PM day. Nothing shipped, nothing proposed, no notification.
- 2026-12-03 (Thu, 8:17 PT PM run): sheet empty. Audit found a P1 layout bug and fixed it (row 2, 7f458ad). Proposed rows 3 to 5. WebFetch of joinarigato.com needs approval in unattended runs, so live checks stay "pushed, live within minutes". The GitHub Pages API is blocked by the proxy.
- 2026-12-03 (Thu, 18:17 PT): no sheet changes; rows 3 to 5 still Needs approval. Not a PM run. Nothing shipped, no notification.
- 2026-12-03 (Thu, 22:17 PT): no sheet changes; rows 3 to 5 still Needs approval. Not a PM run. Nothing shipped, no notification.
- 2026-12-04 (Fri): no sheet changes; rows 3 to 5 still Needs approval. Not a PM day. Nothing shipped, no notification.
- 2026-12-04 (Fri, later run): no sheet changes; rows 3 to 5 still Needs approval. Nothing shipped, no notification.
- 2026-12-04 (Fri, third run): no sheet changes; rows 3 to 5 still Needs approval. Nothing shipped, no notification.
- 2026-12-04 (Fri, fourth run): no sheet changes; rows 3 to 5 still Needs approval. Nothing shipped, no notification.
- 2026-12-04 (Fri, fifth run): no new rows; rows 3 (GoatCounter half) and 5 (founders line) still Needs approval. Nothing shipped, no notification.
- 2026-12-05 (Sat): no new rows; rows 3 and 5 still Needs approval. Not a PM day. Nothing shipped, no notification.
- 2026-12-05 (Sat, later run): no new rows; rows 3 and 5 still Needs approval. Noted 5934eb1 (a chat session, not the sheet) moved the page to a white background with green only on buttons; the brief's navy look is now outdated, follow the live site. Nothing shipped, no notification.
- 2026-12-05 (Sat, third run): no new rows; rows 3 and 5 still Needs approval. Not a PM day. Nothing shipped, no notification.
- 2026-12-06 (Sun): no new rows; rows 3 and 5 still Needs approval. Not a PM day. Nothing shipped, no notification.
- 2026-12-06 (Sun, later run): no new rows; rows 3 and 5 still Needs approval. Not a PM day. Nothing shipped, no notification.
- 2026-12-06 (Sun, third run): no new rows; rows 3 and 5 still Needs approval. Not a PM day. Nothing shipped, no notification.

## Audit 2026-12-03 (local server, same code as live)
- iPhone 13 (390x664): H1 visible at ~0.1s, and ~0.5s on throttled slow 3G (500 kbps, 400 ms). Load event at ~1.0s on 3G. Above-the-fold bytes ~50 to 60 KB (images lazy, below the fold). The hero "Start on Messenger" sits at y=467 in EN and y=513 in FIL: reachable with 0 scrolls and 1 tap. "Join the pilot" is in the header too.
- Desktop 1440: ~173 KB on load. No console errors (the Google Fonts request fails only inside the sandbox).
- BUG (fixed): in Filipino at 721px and up, the step h3s (Humingi / Tanggapin at 7vw) were wider than their 1/3 columns, giving scrollWidth 1458 at 1440 and 798 at 768. Fix: html[lang=fil] .steps h3 clamp(34px,5vw,76px) at min-width 721.
- Note: full-page screenshots show .rise sections blank. This is the scroll-timeline animation (it needs scrolling) and is not a bug; it sits behind @supports.
- Borrower (Manila): gets "cash from family in GCash" quickly, but nothing says it is a loan to repay, or what it costs. -> row 4.
- OFW (Singapore): "help family in one tap" is clear, but they won't know what they commit to (are they liable? do they lend their own money?). Needs team facts before any copy.
- Investor: no team names, no pilot facts, no metrics. -> rows 3 and 5.

## Comps studied
- 2026-12-03: Tala PH (tala.ph/borrow), Wise (via raw.studio teardown), Remitly SG->PH (remitly.com/sg/en/philippines).
  - Tala: Filipino headline with English body. CTA "Download Tala now", repeated at the bottom. SEC registration and CA numbers plus a link to the SEC lending list sit in the FOOTER, not the hero. No fee explanation on the page.
  - Wise: shows full cost and the amount received before commitment; status tracker after payment.
  - Remitly: 4-step "how it works", ~10-question FAQ, app-store star counts plus Trustpilot with a disclaimer. No regulator named on the corridor page.
- Next rotation: GCash, Maya, Kiva, Cash App.
- Research: utsubo.com fintech trust patterns (12 signals; its conversion lift numbers are unsourced, so don't rely on them. The 50 ms first-impression claim cites Stanford Web Credibility). webtonic.io 2026 fintech CRO report and Unbounce finance benchmark not yet read; read next run.

## Proposals
- 2026-12-03 row 3: GoatCounter (cookieless) + ?ref=site_header/site_hero/site_final on m.me links. P3. Needs approval: Peter creates the GoatCounter code; privacy.html update covered by the approval.
- 2026-12-03 row 4: one line saying it's a small loan you pay back (EN+FIL). P2. Needs approval.
- 2026-12-03 row 5: named founders line in the footer. P3. Needs approval.

## Shipped
- 2026-12-05 (chat session, 5934eb1): calmer look: white page, green only on real buttons, chat preview framed as an example, plain labels instead of pills.
- 2026-12-04 (Peter, in chat): two path pages, borrow.html (6-step borrower flow) and vouch.html (5-step guarantor flow), from the Bot Spec doc; "Which one are you?" chooser on the homepage; Messenger links now m.me/joinarigato with ?ref= per button (Joy created the Page at facebook.com/joinarigato); step 3 says "Pay back in 30 days" (covers sheet row 4). No rates or fees stated anywhere.
- 2026-12-03 row 2 (Site bot, Fix P1): Filipino step headings fit on tablet/desktop. 7f458ad.

## Experiments
- None.

## Metrics baseline
- No analytics yet (proposal row 3 pending).
