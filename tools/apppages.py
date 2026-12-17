"""Generates apply.html and v.html. Edit this file, not the HTML.
Run: python3 tools/apppages.py   (optional argument: path to the site root)"""
import re,html,sys,os
root=sys.argv[1] if len(sys.argv)>1 else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
idx=open(root+'/index.html').read()
svg=re.search(r'<svg aria-hidden="true" style="display:none">.*?</svg>\n',idx,re.S).group(0)
footer=re.search(r'<footer>.*?</footer>',idx,re.S).group(0)
def t(en,fil,tag='span',extra=''):
    return f'<{tag}{extra} data-en="{html.escape(en)}" data-fil="{html.escape(fil)}">{en}</{tag}>'
HEADER='''<header class="wrap top">
  <a class="logo" href="/" aria-label="Arigato home"><svg width="40" height="40" viewBox="0 0 200 200" aria-hidden="true"><use href="#plane"/></svg><span>ARIGATO</span></a>
  <nav><div class="lang" role="group" aria-label="Language"><button type="button" data-set-lang="en" aria-pressed="true">EN</button><button type="button" data-set-lang="fil" aria-pressed="false">Tagalog</button></div></nav>
</header>'''
FB='<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M24 12a12 12 0 1 0-13.9 11.9v-8.4h-3V12h3V9.4c0-3 1.8-4.7 4.5-4.7 1.3 0 2.7.2 2.7.2v3h-1.5c-1.5 0-2 .9-2 1.9V12h3.4l-.5 3.5h-2.9v8.4A12 12 0 0 0 24 12z"/></svg>'
WA='<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.9c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2l-.5-.3z"/></svg>'
G='<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.7z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3a7.2 7.2 0 0 1-10.7-3.8h-4v3.1A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.4 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1A7.2 7.2 0 0 1 12 4.8z"/></svg>'
def sso(n_en,n_fil):
    return f'''<button class="sso fb" data-sso="facebook" hidden>{FB}{t('Continue with Facebook','Magpatuloy gamit ang Facebook')}</button>
      <button class="sso" data-sso="google" hidden>{G}{t('Continue with Google','Magpatuloy gamit ang Google')}</button>
      <form class="emailform" novalidate>
        <div class="emailstep">
        <label class="lbl">{t('Your email','Ang email mo')}<input class="field emailin" type="email" inputmode="email" autocomplete="email" placeholder="name@gmail.com" style="margin-top:8px"></label>
        <button class="primary" type="submit">{t('Send me a sign-in email','Padalhan ako ng sign-in email')}</button>
        </div>
        <div class="codestep" hidden>
        <p class="status ok" role="status">{t('We sent a sign-in email to','Nagpadala kami ng sign-in email sa')} <b class="emailshow"></b></p>
        <label class="lbl">{t('Tap the link in it. Or, if it has a 6-digit code, enter it here','I-tap ang link sa email. O kung may 6-digit na code, ilagay dito')}<input class="field codein" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]*" placeholder="123456" style="margin-top:8px;letter-spacing:.3em;font-size:24px;text-align:center"></label>
        <button class="primary" type="submit">{t('Continue','Magpatuloy')}</button>
        <button class="back resend" type="button">{t('Use a different email','Ibang email ang gamitin')}</button>
        </div>
        <p class="err emailerr" role="alert"></p>
      </form>
      {t(n_en,n_fil,'p',' class="hint" style="margin-top:6px"')}'''
def page(fname,title,body,init):
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="robots" content="noindex">
<meta name="theme-color" content="#FFFFFF">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@700&text=ARIGATO&display=swap">
<link rel="stylesheet" href="site.css">
</head>
<body>
{svg}{HEADER}
<main class="app">
{body}
</main>
{footer}
<script src="lang.js"></script>
<script src="config.js"></script>
<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js"></script>
<script src="flow.js"></script>
<script>ArigatoFlow.{init}();</script>
</body>
</html>
'''
CLOSED=f'''<div id="closed" class="closed" hidden>{t('Applying on the website opens soon. For now, message us and our team will help you.','Malapit nang magbukas ang pag-apply sa website. Sa ngayon, i-message kami at tutulungan ka ng team.','p')}<a class="btn" href="https://m.me/joinarigato?ref=web_closed">{t('Message us','I-message kami')}</a></div>'''
def choice(name,val,en,fil): return f'<label class="choice"><input type="radio" name="{name}" value="{val}"><span data-en="{en}" data-fil="{fil}">{en}</span></label>'
TRUST=f'''<p class="trust"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M6 11V8a6 6 0 0 1 12 0v3M5 11h14v10H5z"/></svg>{t('Arigato never asks for your GCash MPIN or OTP.','Hindi kailanman hihingin ng Arigato ang GCash MPIN o OTP mo.')}</p>'''
TICK='<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
MSGR='<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-9l-5 4v-4H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/></svg>'
apply_body=f'''<div class="prog" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
{CLOSED}
<section class="step" id="s1" data-n="1">
  <div class="status no" id="ended" role="status" hidden></div>
  {t('How much do you need?','Magkano ang kailangan mo?','h1')}
  <div class="choices" role="radiogroup" aria-label="Amount">{choice('amount','1000','₱1,000','₱1,000')}{choice('amount','2000','₱2,000','₱2,000')}{choice('amount','3000','₱3,000','₱3,000')}{choice('amount','5000','₱5,000','₱5,000')}</div>
  <div class="price" id="price" role="status" hidden></div>
  {t('What is it for?','Para saan ito?','span',' class="lbl"')}
  <div class="choices" role="radiogroup" aria-label="Purpose">{choice('purpose','medical','Medical','Medikal')}{choice('purpose','school','School','Eskuwela')}{choice('purpose','bills','Bills','Bayarin')}{choice('purpose','family','Family need','Pamilya')}{choice('purpose','other','Other','Iba pa')}</div>
  <button class="primary" id="s1next" disabled>{t('Continue','Magpatuloy')}</button>
  {TRUST}
</section>
<section class="step" id="s2" data-n="2" hidden>
  <button class="back" data-back="s1">← {t('Back','Bumalik')}</button>
  {t('Sign in so we know it’s you','Mag-sign in para makilala ka namin','h1')}
  {t('We use your name and profile only to run your loan. We never post anything.','Ginagamit lang namin ang pangalan at profile mo para sa loan mo. Hindi kami magpo-post ng kahit ano.','p',' class="sub2"')}
  {sso('No email after a minute? Check spam.','Walang email pagkalipas ng isang minuto? Tingnan ang spam.')}
</section>
<section class="step" id="s3" data-n="3" hidden>
  <button class="back" id="s3back">← {t('Back','Bumalik')}</button>
  {t('Ask your family to say yes','Hilingin sa pamilya mo na pumayag','h1')}
  {t('Send this to a relative working in Singapore. They answer with one tap.','Ipadala ito sa kamag-anak mong nagtatrabaho sa Singapore. Isang pindot lang ang sagot nila.','p',' class="sub2"')}
  <div id="bnamewrap" hidden><label class="lbl" for="bname">{t('Your first name','Ang first name mo')}</label><input class="field" id="bname" autocomplete="given-name" maxlength="40"></div>
  {t('Your message','Ang message mo','span',' class="lbl"')}
  <div class="msgprev" id="mprev"></div>
  <label class="check"><input type="checkbox" id="ok3"><span id="ok3text"></span></label>
  <p class="err" id="e3" role="alert"></p>
  <button class="primary" id="wa" disabled>{WA}{t('Ask family on WhatsApp','Itanong sa pamilya sa WhatsApp')}</button>
  <div class="share"><button id="fbm" disabled>Messenger</button><button id="viber" disabled>Viber</button><button id="copy" disabled>{t('Copy','Kopyahin')}</button></div>
  {t('Tick the box first. Then pick how to send it.','I-check muna ang kahon. Saka piliin kung paano ipapadala.','p',' class="hint" id="h3"')}
</section>
<section class="step" id="s4" data-n="4" hidden>
  {t('Waiting for your family to answer','Hinihintay ang sagot ng pamilya mo','h1')}
  <div class="status wait" id="st4" role="status"></div>
  <div class="sum" id="sum4"></div>
  <button class="secondary" id="again">{t('Send the link again','Ipadala ulit ang link')}</button>
  <a class="textlink2" href="https://m.me/joinarigato?ref=web_status">{t('Questions? Message us','May tanong? I-message kami')}</a>
</section>
<section class="step" id="s5" data-n="5" hidden>
  <h1 id="yes-title"></h1>
  <div class="sum big" id="sum5"></div>
  <label class="lbl" for="gnum">{t('Your GCash number','Ang GCash number mo')}</label><input class="field" id="gnum" inputmode="numeric" autocomplete="tel" placeholder="09XX XXX XXXX" maxlength="16">
  <label class="lbl" for="gname">{t('Name on your GCash account','Pangalan sa GCash account mo')}</label><input class="field" id="gname" autocomplete="name" maxlength="80">
  {t('Use your own GCash. The name should match your sign-in name.','Sariling GCash mo ang gamitin. Dapat tugma ang pangalan sa pangalan mo sa pag-sign in.','p',' class="hint"')}
  <p class="err" id="e5" role="alert"></p>
  <button class="primary" id="accept">{t('Accept','Tanggapin')}</button>
  {TRUST}
</section>
<section class="step" id="s6" data-n="5" hidden>
  <h1 id="done-title"></h1>
  <div class="status ok" id="st6" role="status"></div>
  <div class="sum" id="sum6"></div>
  {TRUST}
  <a class="textlink2" href="https://m.me/joinarigato?ref=web_status">{t('Questions? Message us','May tanong? I-message kami')}</a>
</section>'''
vouch_body=f'''{CLOSED}
<div id="g-top" hidden>
  <h1 id="g-title"></h1>
  <ul class="why" id="g-why">
    <li>{TICK}<span id="w1"></span></li>
    <li>{TICK}<span id="w2"></span></li>
    <li>{TICK}{t('You see every loan and can say no any time.','Makikita mo ang bawat loan at puwede kang tumanggi anumang oras.')}</li>
  </ul>
</div>
<section class="step" id="g0" data-n="0" hidden></section>
<section class="step" id="g1" data-n="1" hidden>
  {t('Sign in to answer','Mag-sign in para sumagot','span',' class="lbl"')}
  {sso('This confirms it’s really you. We never post anything.','Kinukumpirma nito na ikaw talaga. Hindi kami magpo-post ng kahit ano.')}
</section>
<section class="step" id="g2" data-n="2" hidden>
  <label class="check consent"><input type="checkbox" id="okv"><span><span id="ctext"></span> <a href="terms.html">{t('Full terms','Buong terms')}</a></span></label>
  <p class="err" id="ge" role="alert"></p>
  <button class="primary" id="yes" disabled>{TICK}{t('I vouch','I-vouch ko')}</button>
  <button class="secondary" id="no">{t('No thanks','Hindi muna')}</button>
</section>
<section class="step" id="g3" data-n="3" hidden>
  <div class="status ok" id="g-done" role="status"></div>
  <a class="textlink2" href="/">{t('What is Arigato?','Ano ang Arigato?')}</a>
</section>'''
open(root+'/apply.html','w').write(page('apply.html','Apply — Arigato',apply_body,'apply'))
open(root+'/v.html','w').write(page('v.html','Vouch — Arigato',vouch_body,'vouch'))

lender_body=f"""<div id="closed" class="closed" hidden>{t('Investor login opens soon.','Malapit nang magbukas ang investor login.','p')}</div>
<section class="step" id="l1" data-n="0" hidden>
  <p class="kicker" style="margin:0 0 8px">{t('Investors','Mga investor')}</p>
  {t('Sign in to see your investment','Mag-sign in para makita ang investment mo','h1')}
  {t('Use the email you gave the Arigato team.','Gamitin ang email na ibinigay mo sa Arigato team.','p',' class="sub2"')}
  {sso('No email after a minute? Check spam.','Walang email pagkalipas ng isang minuto? Tingnan ang spam.')}
</section>
<section class="step" id="l0" data-n="0" hidden>
  {t('This email isn’t on our investor list','Wala ang email na ito sa listahan ng investor','h1')}
  <p class="sub2"><span id="lmail"></span></p>
  <button class="secondary" id="lout">{t('Try a different email','Sumubok ng ibang email')}</button>
  <a class="secondary" href="mailto:hello@joinarigato.com">{t('Contact the team','Kontakin ang team')}</a>
</section>
<section class="step dash" id="l2" data-n="0" hidden>
  <p class="hello" id="lhello"></p>
  <div class="earn"><small>{t('Interest paid to you','Interes na naibayad sa iyo')}</small><b id="learned">0</b><span id="lsince"></span></div>
  <div class="nextpay"><div><small>{t('Next interest payment','Susunod na bayad ng interes')}</small><b id="lnext"></b></div><div class="amt" id="lnextamt"></div><div class="bar" aria-hidden="true"><i id="lbar"></i></div><span id="ldays"></span></div>
  <div class="tiles">
    <div><small>{t('Your capital','Ang kapital mo')}</small><b id="lcap"></b></div>
    <div><small>{t('Rate','Rate')}</small><b id="lrate"></b></div>
  </div>
  {t('Your capital at work','Ang kapital mo, gumagana','h2')}
  <div class="tiles four">
    <div><small>{t('Families helped','Pamilyang natulungan')}</small><b id="pfam">0</b></div>
    <div><small>{t('Loans funded','Loan na napondohan')}</small><b id="ploans">0</b></div>
    <div><small>{t('Lent out','Naipautang')}</small><b id="plent">₱0</b></div>
    <div><small>{t('Paid back','Naibalik')}</small><b id="prepaid">₱0</b></div>
  </div>
  {t('Totals across all Arigato loans.','Kabuuan ng lahat ng loan ng Arigato.','p',' class="hint"')}
  {t('Interest payments to you','Mga bayad ng interes sa iyo','h2')}
  <ul class="pays" id="lpays"></ul>
  <button class="secondary" id="lout2" style="margin-top:28px">{t('Sign out','Mag-sign out')}</button>
</section>"""
open(root+'/lenders.html','w').write(page('lenders.html','Investors — Arigato',lender_body,'lender'))
