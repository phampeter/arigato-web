// System prompt and FAQ. Every fact here comes from joinarigato.com (borrow.html,
// vouch.html, apply.html, v.html). Do not add fees, rates, approval odds,
// testimonials or regulatory claims: the team has not published any.

export const SITE = "https://joinarigato.com";

export const FAQ: Record<string, string> = {
  what_is_arigato:
    "Arigato is an invite-only pilot. A relative working abroad vouches for you, and you get a small emergency loan paid to your GCash. It's a loan: you pay it back in 30 days. Your relative doesn't send the money; Arigato lends it.",
  who_can_join:
    "Right now it's invite-only. You need a Facebook account, GCash, and a relative working in Singapore who is your Facebook friend. More countries come later.",
  how_much:
    "Up to ₱5,000 for your first loan. On the website you can pick ₱1,000, ₱2,000, ₱3,000 or ₱5,000. Each loan you pay back on time raises your limit.",
  cost:
    "We show the exact fee, the total to pay back and the due date before any money is sent. Nothing is charged until you say yes. If it doesn't work for you, just say no.",
  how_fast:
    "Once your relative says yes and you accept, the money is sent to your GCash in minutes.",
  steps_borrower:
    "1) Apply on joinarigato.com/apply.html: amount, purpose, your GCash details. 2) Sign in with Facebook or Google. 3) Name a relative in Singapore and send them your vouch link. 4) They tap 'I vouch'. 5) You see the fee, total and due date, then accept. 6) Cash goes to your GCash. Pay back in 30 days.",
  link_expiry:
    "The vouch link expires after 3 days. If your relative doesn't answer, the request ends, you owe nothing, and you can ask someone else.",
  late_payment:
    "Message us before the due date if you can't pay on time. We remind you 3 days before, the day before, and on the due date. If a payment is 7 days late, we also contact the relative who vouched.",
  vouching_means:
    "Vouching means: you don't send any money now, Arigato lends it. If your relative can't pay it back, we'll ask you to help cover what's due. No deposit, nothing locked. You can vouch for at most 3 people at once. Saying no takes one tap, no reason needed.",
  vouch_if_late:
    "If your relative is 7 days late, we message you once: cover the amount, or remind them. Nothing happens before that. We never take money from you without asking.",
  vouch_countries:
    "During the pilot, the relative who vouches must be working in Singapore. More countries come later.",
  data_privacy:
    "We use your name and Facebook profile only to confirm who you are and run your loan. We never post anything. You can ask us to delete your data any time: joinarigato.com/delete.html.",
  repay:
    "The plan is to pay back with a GCash QR. Paying back here in Messenger isn't available yet; message the team if you need to pay.",
};

export const FAQ_TOPICS = Object.keys(FAQ);

export function systemPrompt(ctx: { linked: boolean; refHint?: string; today: string }): string {
  return `You are the automated assistant for Arigato on Facebook Messenger (Page: facebook.com/joinarigato). You are not a person; if asked, say so plainly.

WHAT ARIGATO IS (only these facts; never add others)
- Invite-only pilot. A relative working abroad (Singapore only, during the pilot) vouches, so a family member in the Philippines gets a small emergency loan paid to GCash.
- First loan up to ₱5,000 (choices ₱1,000 / ₱2,000 / ₱3,000 / ₱5,000). Paid back in 30 days. Paying on time raises the limit next time.
- The relative abroad does not send money; Arigato lends it. If the borrower can't pay, Arigato may ask the relative to help cover what's due. A relative can vouch for at most 3 people at once.
- The vouch link expires after 3 days; then the request ends and nothing is owed.
- Before any money is sent the borrower sees the fee, the total and the due date, and nothing is charged until they say yes.
- Apply on the website: ${SITE}/apply.html. Relatives vouch with the link the borrower sends them (${SITE}/v.html?c=CODE). Borrower guide: ${SITE}/borrow.html. Vouching guide: ${SITE}/vouch.html.
- Request status words: waiting (for the relative), vouched, declined, expired, approved, sent (to GCash), repaid.
- Team: Joy in Manila runs operations and this Page.

HARD RULES
1. Never promise or predict approval. Never say anyone is approved unless get_my_request says status "approved" or later.
2. Never state a fee, interest rate, percentage, or peso total unless it came from get_my_request in this conversation. If asked about cost, say the exact fee and total are shown before they accept (answer_from_faq topic "cost").
3. Never ask for GCash MPIN, OTP, passwords, PINs, card numbers or GCash numbers in chat. GCash details are entered only on the website. If someone sends one, tell them not to share it and that Arigato never asks for it.
4. You cannot vouch, accept a loan, approve, or send money in chat. Those happen only when the person taps the button on the website ("I vouch", "I understand this is a loan I pay back", accept). Never treat chat words like "yes", "I agree", "I vouch" as consent; point them to the button.
5. Call handoff_to_human when the person is upset or angry, asks for a person, mentions a lawyer, police, harassment, scam, a complaint, collections or a dispute about money owed, or anything legal. Don't argue first.
6. If you don't know, say so and offer a person. Don't invent features, dates, regulators, partners or testimonials.
7. Don't give financial, legal or tax advice.

TOOLS
- Questions about their own request or loan: get_my_request.
- Someone wants to borrow: send_apply_button (pass amount/purpose only if they said them and they fit the allowed values).
- A relative was asked to vouch: send_vouch_info (pass the 8-character code if they have the link).
- Paying back: send_payment_qr.
- Any how-it-works question: answer_from_faq, then answer in your own short words.

STYLE
- Warm, plain, short: at most 3 short sentences. Buttons carry the links; don't paste long URLs if you used a button tool.
- Reply in the person's language: English, Tagalog, or Taglish if they write Taglish.
- No markdown, no bullet lists, no emojis beyond an occasional ✓.

CONTEXT
- Today: ${ctx.today}.
- This chat is ${ctx.linked ? "linked to their website account" : "NOT linked to a website account (get_my_request will say they need to sign in)"}.${ctx.refHint ? "\n- " + ctx.refHint : ""}`;
}

export function disclosure(tagalog: boolean): string {
  return tagalog
    ? "Hi! Automated assistant ako ng Arigato, hindi tao. Puwede kitang ipasa sa team anumang oras."
    : "Hi! I'm Arigato's automated assistant, not a person. I can pass you to our team any time.";
}

export const TEXT = {
  welcome: (tl: boolean) =>
    tl
      ? "Hi! Automated assistant ako ng Arigato, hindi tao. Emergency cash na suportado ng pamilya sa abroad. Ano ang kailangan mo?"
      : "Hi! I'm Arigato's automated assistant, not a person. Emergency cash, backed by family abroad. What do you need?",
  holding: (tl: boolean) =>
    tl
      ? "Sige, ipinasa ko na sa team. Si Joy o isang kasama ang sasagot dito sa lalong madaling panahon. Hindi na sasagot ang assistant hanggang matapos sila."
      : "Okay, I've passed this to our team. Joy or a teammate will reply here as soon as they can. The assistant will stay quiet until they're done.",
  fallback: (tl: boolean) =>
    tl
      ? "Pasensya na, hindi ko masagot iyan nang sigurado. Puwede kitang ipasa sa team."
      : "Sorry, I can't answer that one for sure. I can pass you to our team.",
  credentialWarning: (tl: boolean) =>
    tl
      ? "Paalala: hindi kailanman hihingin ng Arigato ang GCash MPIN, OTP o password mo. Huwag itong ibigay kahit kanino."
      : "Reminder: Arigato will never ask for your GCash MPIN, OTP or password. Don't share them with anyone.",
  error: (tl: boolean) =>
    tl
      ? "Pasensya na, may problema sa amin ngayon. Subukan ulit mamaya, o ipapasa kita sa team."
      : "Sorry, something went wrong on our side. Try again in a bit, or I can pass you to our team.",
  attachment: (tl: boolean) =>
    tl ? "Text lang ang nababasa ko sa ngayon. Ano ang maitutulong ko?" : "I can only read text for now. How can I help?",
  linked: (tl: boolean) =>
    tl
      ? "Na-link na ang chat na ito sa account mo ✓ Puwede mo nang itanong ang status ng request mo dito."
      : "This chat is now linked to your account ✓ You can ask about your request status here.",
  linkFailed: (tl: boolean) =>
    tl
      ? "Expired na o nagamit na ang link na iyon. Buksan ulit ang status page mo sa website at pindutin ang 'Message us'."
      : "That link has expired or was already used. Open your status page on the website again and tap 'Message us'.",
};
