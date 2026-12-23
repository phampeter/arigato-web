/* Arigato web flow: borrower apply (apply.html) and guarantor vouch (v.html). */
(function(){
  /* Pilot price: one flat fee. The database computes the stored fee and total (supabase/schema.sql); keep the two in step. */
  var FEE_RATE = 0.10;
  var TERM_DAYS = 30;

  var cfg = window.ARIGATO || {};
  var live = !!(cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase);
  var sb = live ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey) : null;
  var KEY = 'arigato-apply-draft';
  var COLS = 'id,code,borrower_first_name,amount,fee,total_due,purpose,guarantor_first_name,status,created_at,expires_at,decided_at,accepted_at';
  function $(s){ return document.querySelector(s); }
  function fil(){ return document.documentElement.lang === 'fil'; }
  function T(en, f){ return fil() ? f : en; }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
  function save(d){ try{ localStorage.setItem(KEY, JSON.stringify(d)); }catch(e){} }
  function load(){ try{ return JSON.parse(localStorage.getItem(KEY)||'{}'); }catch(e){ return {}; } }
  function peso(n){ return '₱' + Number(n).toLocaleString('en-PH'); }
  function feeOf(a){ return Math.round(a * FEE_RATE); }
  function nameFromEmail(user){ var w = String((user && user.email) || '').split('@')[0].split(/[._\-+0-9]/)[0]; return w ? w.charAt(0).toUpperCase() + w.slice(1, 40).toLowerCase() : ''; }
  function dueOf(r){ return r.total_due || (r.amount + feeOf(r.amount)); }
  function firstName(user){
    var m = (user && user.user_metadata) || {};
    return String(m.given_name || m.full_name || m.name || '').trim().split(/\s+/)[0].slice(0, 40);
  }
  var PURPOSE = {medical:['Medical','Medikal'],school:['School','Eskuwela'],bills:['Bills','Bayarin'],family:['Family need','Pamilya'],other:['Other','Iba pa']};
  var FOR = {medical:[' for a medical need',' para sa pagpapagamot'],school:[' for school',' para sa eskuwela'],bills:[' for bills',' para sa mga bayarin'],family:[' for a family need',' para sa pamilya'],other:['','']};
  function show(id){
    document.querySelectorAll('.step').forEach(function(s){ s.hidden = s.id !== id; });
    var el = document.getElementById(id), n = el ? parseInt(el.dataset.n, 10) || 0 : 0;
    document.querySelectorAll('.prog i').forEach(function(b, i){ b.classList.toggle('on', i < n); });
    window.scrollTo(0, 0);
  }
  function sso(provider){
    if (!live) return;
    sb.auth.signInWithOAuth({ provider: provider, options: { redirectTo: location.href.split('#')[0] } });
  }
  document.addEventListener('click', function(e){
    var b = e.target.closest('[data-sso]'); if (b) { e.preventDefault(); sso(b.dataset.sso); }
  });
  // Show only the sign-in providers that are switched on in config.js (email link always works).
  (cfg.providers || []).forEach(function(p){
    document.querySelectorAll('[data-sso="' + p + '"]').forEach(function(b){ b.hidden = false; });
  });
  document.addEventListener('submit', async function(e){
    var f = e.target.closest('.emailform'); if (!f) return;
    e.preventDefault(); if (!live) return;
    var err = f.querySelector('.emailerr'), es = f.querySelector('.emailstep'), cs = f.querySelector('.codestep');
    var email = (f.querySelector('.emailin').value || '').trim();
    var btn = (cs.hidden ? es : cs).querySelector('.primary');
    err.textContent = '';
    if (cs.hidden) {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { err.textContent = T('Enter a valid email address.','Maglagay ng tamang email address.'); return; }
      btn.disabled = true;
      var r;
      try {
        r = await Promise.race([
          sb.auth.signInWithOtp({ email: email, options: { shouldCreateUser: true, emailRedirectTo: location.href.split('#')[0] } }),
          new Promise(function(res){ setTimeout(function(){ res({ error: { message: 'timeout (no reply in 20s)' } }); }, 20000); })
        ]);
      } catch (x) { r = { error: x || { message: 'network' } }; }
      btn.disabled = false;
      if (r.error) {
        if (window.console) console.error('Arigato sign-in:', r.error);
        err.textContent = T('We could not send the code. Wait a minute and try again.','Hindi naipadala ang code. Maghintay ng isang minuto at subukan ulit.') + ' (' + String(r.error.message || r.error.status || 'error').slice(0, 80) + ')';
        return;
      }
      f.querySelector('.emailshow').textContent = email;
      es.hidden = true; cs.hidden = false; f.querySelector('.codein').focus();
    } else {
      var code = (f.querySelector('.codein').value || '').replace(/\D/g, '');
      if (code.length !== 6) { err.textContent = T('Enter the 6 digits from the email.','Ilagay ang 6 na numero mula sa email.'); return; }
      btn.disabled = true;
      var v;
      try {
        v = await Promise.race([
          sb.auth.verifyOtp({ email: email, token: code, type: 'email' }),
          new Promise(function(res){ setTimeout(function(){ res({ error: { message: 'timeout' } }); }, 20000); })
        ]);
      } catch (x) { v = { error: x || { message: 'network' } }; }
      if (v.error) { btn.disabled = false; err.textContent = T('That code didn’t work. Check the newest email and try again.','Hindi gumana ang code. Tingnan ang pinakabagong email at subukan ulit.'); return; }
      location.reload();
    }
  });
  document.addEventListener('input', function(e){
    if (e.target.classList && e.target.classList.contains('codein') && e.target.value.replace(/\D/g,'').length === 6) {
      e.target.form.requestSubmit ? e.target.form.requestSubmit() : e.target.form.dispatchEvent(new Event('submit', {cancelable:true, bubbles:true}));
    }
  });
  document.addEventListener('click', function(e){
    var r = e.target.closest('.resend'); if (!r) return;
    var f = r.closest('.emailform'); f.querySelector('.codestep').hidden = true; f.querySelector('.emailstep').hidden = false; f.querySelector('.codein').value = '';
  });
  function notLive(){
    var c = $('#closed'); if (c) c.hidden = false;
    document.querySelectorAll('.step').forEach(function(s){ s.hidden = true; });
    var p = $('.prog'); if (p) p.hidden = true;
  }
  function sumHTML(r){
    return '<div><small>' + T('You get','Matatanggap') + '</small><b>' + peso(r.amount) + '</b></div>' +
           '<div><small>' + T('Fee','Bayad') + '</small><b>' + peso(dueOf(r) - r.amount) + '</b></div>' +
           '<div><small>' + T('Pay back','Ibalik') + '</small><b>' + peso(dueOf(r)) + '</b></div>';
  }

  /* ---------- Borrower ---------- */
  async function apply(){
    var d = load(), user = null, req = null, creating = null, pasted = false, screen = 's1', timer = null;
    // Prefill from the Messenger assistant's button: apply.html?amount=2000&purpose=bills
    var qs = new URLSearchParams(location.search);
    if (['1000','2000','3000','5000'].indexOf(qs.get('amount')) > -1) d.amount = +qs.get('amount');
    if (PURPOSE.hasOwnProperty(qs.get('purpose'))) d.purpose = qs.get('purpose');

    function picked(n){ var i = document.querySelector('input[name=' + n + ']:checked'); return i ? i.value : null; }
    function cur(){ return req || { amount: +(picked('amount') || d.amount || 0) }; }
    function link(){ return req ? location.origin + '/v.html?c=' + req.code : ''; }
    function myName(){ return (req && req.borrower_first_name) || firstName(user) || ($('#bname').value || '').trim(); }
    function message(){
      var n = myName(), a = peso(cur().amount);
      return T('Hi! ' + (n ? 'This is ' + n + '. ' : '') + 'I asked Arigato for an emergency loan of ' + a + '. Can you vouch for me? It is one tap and you send nothing: ',
               'Hi! ' + (n ? 'Si ' + n + ' ito. ' : '') + 'Humingi ako sa Arigato ng emergency loan na ' + a + '. Puwede mo ba akong i-vouch? Isang pindot lang at wala kang ipapadala: ');
    }
    function go(id){ screen = id; render(); show(id); }

    function render(){
      var a = +(picked('amount') || 0);
      $('#price').hidden = !a;
      if (a) $('#price').innerHTML = '<div><small>' + T('Borrow','Hiramin') + '</small><b>' + peso(a) + '</b></div>' +
        '<div><small>' + T('Fee','Bayad') + '</small><b>' + peso(feeOf(a)) + '</b></div>' +
        '<div><small>' + T('Pay back','Ibalik') + '</small><b>' + peso(a + feeOf(a)) + '</b></div>' +
        '<p>' + T('Pay back ' + peso(a + feeOf(a)) + ' in ' + TERM_DAYS + ' days.', 'Ibalik ang ' + peso(a + feeOf(a)) + ' sa loob ng ' + TERM_DAYS + ' araw.') + '</p>';
      $('#s1next').disabled = !(a && picked('purpose'));
      var c = cur(), due = c.amount ? peso(dueOf(c)) : '';
      $('#ok3text').innerHTML = T('I understand this is a loan I pay back (' + due + ' within ' + TERM_DAYS + ' days after it’s sent). I agree to the <a href="terms.html">Terms</a> and <a href="privacy.html">Privacy Policy</a>.',
        'Naiintindihan kong utang ito na babayaran ko (' + due + ' sa loob ng ' + TERM_DAYS + ' araw matapos ipadala). Pumapayag ako sa <a href="terms.html">Terms</a> at <a href="privacy.html">Privacy Policy</a>.');
      $('#mprev').innerHTML = esc(message()) + '<span>' + (req ? esc(link().replace(/^https?:\/\//, '')) : T('your private link','ang private link mo')) + '</span>';
      var ready = !!req;
      ['#fbm','#wa','#viber','#copy'].forEach(function(s){ $(s).disabled = !ready; });
      $('#ok3').checked = ready || $('#ok3').checked; $('#ok3').disabled = ready || !!creating;
      $('#h3').hidden = ready && !pasted;
      if (ready) $('#h3').textContent = T('Message copied. Paste it in the chat with your relative.','Nakopya ang message. I-paste ito sa chat ninyo ng kamag-anak mo.');
      $('#bnamewrap').hidden = ready || !!firstName(user);
      if (!req) return;
      var left = Math.ceil((new Date(req.expires_at) - Date.now()) / 864e5);
      var ends = !(left >= 0) ? '' : left <= 1 ? T('Ends today.','Matatapos ngayong araw.') : T('Ends in ' + left + ' days.','Matatapos sa loob ng ' + left + ' araw.');
      var mail = user && user.email;
      $('#st4').innerHTML = '<span>' + ends + ' ' + (mail ? T('We’ll email you at <b>' + esc(mail) + '</b> when they answer.','I-e-email ka namin sa <b>' + esc(mail) + '</b> kapag sumagot sila.')
        : T('Come back to this page to see their answer.','Bumalik sa page na ito para makita ang sagot nila.')) + '</span>';
      $('#sum4').innerHTML = $('#sum6').innerHTML = sumHTML(req);
      var g = req.guarantor_first_name;
      $('#yes-title').textContent = g ? T(g + ' said yes.','Pumayag si ' + g + '.') : T('Your family said yes.','Pumayag ang pamilya mo.');
      var by = new Date(Date.now() + TERM_DAYS * 864e5).toLocaleDateString(fil() ? 'fil-PH' : 'en-PH', { month: 'long', day: 'numeric' });
      $('#sum5').innerHTML = sumHTML(req) + '<p>' + T('<b>' + peso(req.amount) + '</b> to your GCash. Pay back <b>' + peso(dueOf(req)) + '</b> within ' + TERM_DAYS + ' days of sending. That is ' + by + ' if we send it today.',
        '<b>' + peso(req.amount) + '</b> sa GCash mo. Bayaran ang <b>' + peso(dueOf(req)) + '</b> sa loob ng ' + TERM_DAYS + ' araw mula sa pagpapadala. ' + by + ' iyon kung maipadala ngayong araw.') + '</p>';
      var sent = req.status === 'sent';
      $('#done-title').textContent = sent ? T('Sent to your GCash','Naipadala na sa GCash mo') : T('You’re all set','Ayos na');
      $('#st6').textContent = sent ? T('Pay back ' + peso(dueOf(req)) + ' within ' + TERM_DAYS + ' days.','Bayaran ang ' + peso(dueOf(req)) + ' sa loob ng ' + TERM_DAYS + ' araw.')
        : T('Our team is sending it. You’ll get a message when it lands.','Ipinapadala na ito ng team namin. Makakatanggap ka ng message kapag dumating na.');
    }
    window.onArigatoLang = render;

    document.querySelectorAll('input[name=amount],input[name=purpose]').forEach(function(i){
      if (d.amount && i.name==='amount' && i.value==String(d.amount)) i.checked = true;
      if (d.purpose && i.name==='purpose' && i.value==d.purpose) i.checked = true;
      i.addEventListener('change', render);
    });
    render();
    if (!live) { notLive(); return; }

    $('#s1next').onclick = function(){
      d.amount = +picked('amount'); d.purpose = picked('purpose'); save(d);
      go(user ? 's3' : 's2');
    };
    document.querySelectorAll('[data-back]').forEach(function(b){ b.onclick = function(){ go(b.dataset.back); }; });
    $('#s3back').onclick = function(){ go(req ? 's4' : 's1'); };
    $('#again').onclick = function(){ go('s3'); };
    $('#bname').oninput = render;

    /* Which screen a saved request belongs on. */
    function place(r){
      var s = r && r.status;
      if (s === 'waiting' && new Date(r.expires_at) < new Date()) s = 'expired';
      if (s === 'waiting') return 's4';
      if (s === 'vouched') return 's5';
      if (s === 'accepted' || s === 'approved' || s === 'sent') return 's6';
      return null;
    }
    async function latest(){
      var q = await sb.from('requests').select(COLS).order('created_at', {ascending:false}).limit(1);
      return q.data && q.data[0];
    }
    async function poll(){
      if (!req || req.status !== 'waiting' || document.hidden) return;
      var r = await latest(); if (!r || r.id !== req.id || r.status === req.status) return;
      req = r; var to = place(r);
      if (to) go(to); else { req = null; ended(r); go('s1'); }
    }
    function watch(){ if (!timer) { timer = setInterval(poll, 15000); document.addEventListener('visibilitychange', poll); } }
    function ended(r){
      var e = $('#ended'); e.hidden = false;
      var txt = r.status === 'declined' ? ['Your last request ended: your relative said no. You can ask someone else.','Natapos ang huli mong request: hindi pumayag ang kamag-anak mo. Puwede kang humiling sa iba.']
        : ['Your last request ended after 3 days with no answer. You can ask again.','Natapos ang huli mong request pagkalipas ng 3 araw nang walang sagot. Puwede kang humiling ulit.'];
      e.innerHTML = '<span data-en="' + esc(txt[0]) + '" data-fil="' + esc(txt[1]) + '">' + T(txt[0], txt[1]) + '</span>';
    }

    /* Ticking the box is the consent: it creates the one request row, and the share buttons unlock when it exists. */
    $('#ok3').onchange = function(){
      if (!$('#ok3').checked || req || creating) return;
      var name = firstName(user) || $('#bname').value.trim();
      if (!name) { $('#ok3').checked = false; $('#e3').textContent = T('Type your first name first.','Ilagay muna ang first name mo.'); return; }
      $('#e3').textContent = '';
      creating = sb.from('requests').insert({ borrower_first_name: name, amount: d.amount, purpose: d.purpose }).select(COLS).single().then(function(r){
        creating = null;
        if (r.error || !r.data) { $('#ok3').checked = false; $('#e3').textContent = T('Something went wrong. Please try again, or message us.','May mali. Subukan ulit, o i-message kami.'); render(); return; }
        req = r.data; try{ localStorage.removeItem(KEY); }catch(e){}
        render(); watch();
      });
      render();
    };
    function copyText(){ try{ return navigator.clipboard.writeText(message() + link()); }catch(e){ return Promise.reject(e); } }
    function shared(){ setTimeout(function(){ if (screen === 's3') go('s4'); }, 1200); }
    $('#fbm').onclick = function(){
      Promise.resolve(copyText()).catch(function(){});   // Messenger's share link carries only the link, so keep the words ready to paste
      if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) location.href = 'fb-messenger://share/?link=' + encodeURIComponent(link());
      else window.open('https://www.messenger.com/', '_blank', 'noopener');
      pasted = true; render(); shared();
    };
    $('#wa').onclick = function(){ window.open('https://wa.me/?text=' + encodeURIComponent(message() + link()), '_blank', 'noopener'); shared(); };
    $('#viber').onclick = function(){ location.href = 'viber://forward?text=' + encodeURIComponent(message() + link()); shared(); };
    $('#copy').onclick = function(){
      var b = $('#copy'), done = function(){ b.textContent = T('Copied ✓','Nakopya ✓'); shared(); };
      Promise.resolve(copyText()).then(done, function(){ window.prompt(T('Copy this message','Kopyahin ang message na ito'), message() + link()); shared(); });
    };

    $('#accept').onclick = async function(){
      var num = $('#gnum').value.replace(/\D/g,''); if (num.indexOf('63')===0) num = '0'+num.slice(2);
      var nm = $('#gname').value.trim().replace(/\s+/g, ' ');
      if (!/^09\d{9}$/.test(num)) { $('#e5').textContent = T('Enter an 11-digit GCash number that starts with 09.','Ilagay ang 11-digit na GCash number na nagsisimula sa 09.'); return; }
      if (nm.length < 2) { $('#e5').textContent = T('Type the name on your GCash account.','Ilagay ang pangalan sa GCash account mo.'); return; }
      $('#e5').textContent = ''; $('#accept').disabled = true;
      var res = await sb.rpc('accept', { p_gcash_number: num, p_gcash_name: nm });
      if (res.error) { $('#accept').disabled = false; $('#e5').textContent = T('Something went wrong. Please try again, or message us.','May mali. Subukan ulit, o i-message kami.'); return; }
      req.status = 'accepted'; go('s6');
    };

    user = (await sb.auth.getUser()).data.user;
    if (user) {
      var r = await latest(), to = place(r);
      if (to) { req = r; watch(); go(to); return; }
      if (r && (r.status === 'declined' || r.status === 'expired' || r.status === 'waiting')) ended(r);
    }
    go(user && d.amount && d.purpose ? 's3' : 's1');
  }

  /* ---------- Guarantor ---------- */
  async function vouch(){
    var code = new URLSearchParams(location.search).get('c') || '';
    if (!live) { notLive(); return; }
    var pv = await sb.rpc('request_preview', { p_code: code });
    var r = pv.data && pv.data[0], state = null, user = null;
    $('#g-top').hidden = false;
    function consent(){
      return T('If ' + r.borrower_first_name + ' doesn’t pay back ' + peso(dueOf(r)) + ' within ' + TERM_DAYS + ' days, Arigato may ask me to cover it.',
               'Kapag hindi nabayaran ni ' + r.borrower_first_name + ' ang ' + peso(dueOf(r)) + ' sa loob ng ' + TERM_DAYS + ' araw, puwede akong hingan ng Arigato na bayaran ito.');
    }
    function render(){
      if (!r) { $('#g-title').textContent = T('This link isn’t valid.','Hindi valid ang link na ito.'); $('#g-why').hidden = true; return; }
      var b = r.borrower_first_name, f = FOR[r.purpose] || FOR.other;
      $('#g-title').textContent = T(b + ' needs ' + peso(r.amount) + f[0] + '.', 'Kailangan ni ' + b + ' ng ' + peso(r.amount) + f[1] + '.');
      $('#w1').textContent = T(b + ' gets it today. You send nothing.', 'Matatanggap ito ni ' + b + ' ngayong araw. Wala kang ipapadala.');
      $('#w2').textContent = T('You only pay if ' + b + ' doesn’t (up to ' + peso(dueOf(r)) + ').', 'Magbabayad ka lang kung hindi magbayad si ' + b + ' (hanggang ' + peso(dueOf(r)) + ').');
      $('#ctext').textContent = consent();
      $('#g-why').hidden = !!state;
      if (state) {
        var me = firstName(user);
        $('#g-done').textContent = {
          vouched: T('Thank you' + (me ? ', ' + me : '') + '. ' + b + ' can now accept the loan. We’ll let you know when it’s sent and when it’s repaid.',
                     'Salamat' + (me ? ', ' + me : '') + '. Puwede nang tanggapin ni ' + b + ' ang loan. Sasabihan ka namin kapag naipadala na at kapag nabayaran na.'),
          declined: T('Done. We’ll tell ' + b + ' the request ended. No reason needed.','Tapos na. Sasabihin namin kay ' + b + ' na natapos ang request. Hindi kailangan ng dahilan.'),
          expired: T('This request ended after 3 days.','Natapos ang request na ito pagkalipas ng 3 araw.')
        }[state] || T('This request has already been answered.','Nasagot na ang request na ito.');
        $('#g-done').className = 'status ' + (state === 'vouched' ? 'ok' : 'no');
      }
    }
    function finish(s){ state = s; render(); show('g3'); }
    window.onArigatoLang = render;
    render();
    if (!r) { show('g0'); return; }
    if (r.status !== 'waiting' || r.expired) { finish(r.expired ? 'expired' : r.status === 'declined' ? 'declined' : 'answered'); return; }
    user = (await sb.auth.getUser()).data.user;
    show(user ? 'g2' : 'g1');
    $('#okv').onchange = function(){ $('#yes').disabled = !$('#okv').checked; };
    async function decide(v){
      $('#yes').disabled = true; $('#no').disabled = true;
      var res = await sb.rpc('decide', { p_code: code, p_vouch: v, p_name: firstName(user) || nameFromEmail(user) || null, p_consent_text: v ? consent() : null });
      if (res.error) {
        var m = res.error.message || '';
        $('#ge').textContent = m.indexOf('same_person') > -1 ? T('You can’t vouch for your own request.','Hindi mo puwedeng i-vouch ang sarili mong request.')
          : m.indexOf('too_many_active') > -1 ? T('You’re already vouching for 3 people. Wait until one is repaid.','May 3 ka nang vina-vouch. Hintayin munang mabayaran ang isa.')
          : T('Something went wrong. Please try again.','May mali. Subukan ulit.');
        $('#no').disabled = false; $('#okv').onchange(); return;
      }
      finish(res.data);
    }
    $('#yes').onclick = function(){ if ($('#okv').checked) decide(true); };
    $('#no').onclick = function(){ decide(false); };
  }


  /* ---------- Lender (debt investor) dashboard ---------- */
  function money(n, cur){ var sym = {USD:'$',SGD:'S$',PHP:'₱'}[cur] || ''; return sym + Number(n).toLocaleString('en-US', {maximumFractionDigits: 2}); }
  function fmtDate(d){ return d.toLocaleDateString(fil() ? 'fil-PH' : 'en-US', {month:'short', day:'numeric', year:'numeric'}); }
  function countUp(el, to, fmt){
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = fmt(to); return; }
    var t0 = null; function step(ts){ if (!t0) t0 = ts; var k = Math.min(1, (ts - t0) / 600); k = 1 - Math.pow(1 - k, 3); el.textContent = fmt(Math.round(to * k)); if (k < 1) requestAnimationFrame(step); else el.textContent = fmt(to); }
    requestAnimationFrame(step);
  }
  async function lender(){
    if (!live) { notLive(); return; }
    // Session is read locally (no network round trip); the database still checks the token on every query.
    var sess = (await sb.auth.getSession()).data.session, user = sess && sess.user;
    async function out(){ await sb.auth.signOut(); location.reload(); }
    if (!user) { show('l1'); return; }
    // All three reads at once instead of one after another.
    var res = await Promise.all([
      sb.from('lenders').select('*').limit(1),
      sb.from('lender_payments').select('paid_on,amount,note').order('paid_on', {ascending:false}),
      sb.rpc('lender_impact')
    ]);
    var L = res[0].data && res[0].data[0];
    if (!L) { $('#lmail').textContent = user.email || ''; $('#lout').onclick = out; show('l0'); return; }
    var pays = res[1].data || [];
    // Families and loans funded since this lender joined, from the team's loan ledger. Hidden until there is something to show.
    var imp = (!res[2].error && (res[2].data || [])[0]) || {};
    var first = true;
    function render(){
      var cur = L.currency, monthly = Number(L.principal) * Number(L.monthly_rate);
      var paid = pays.reduce(function(a, p){ return a + Number(p.amount); }, 0);
      var start = new Date(L.start_date + 'T00:00:00'), now = new Date(), next = new Date(start), prev = new Date(start), i = 0;
      while (next <= now) { prev = new Date(next); i++; next = new Date(start.getFullYear(), start.getMonth() + i, start.getDate()); }
      var days = Math.max(0, Math.ceil((next - now) / 864e5)), span = Math.max(1, (next - prev) / 864e5);
      var due = new Date(start.getFullYear(), start.getMonth() + Number(L.term_months || 12), start.getDate());
      var rate = (Number(L.monthly_rate) * 100).toFixed(1).replace(/\.0$/, '');
      $('#lhello').textContent = T('Hi ' + L.name, 'Hi ' + L.name);
      $('#lsince').textContent = T('since ' + fmtDate(start) + ' · ' + rate + '% a month', 'mula ' + fmtDate(start) + ' · ' + rate + '% kada buwan');
      $('#lnext').textContent = fmtDate(next);
      $('#lnextamt').textContent = money(monthly, cur);
      $('#ldays').textContent = days === 0 ? T('Today','Ngayon') : T('in ' + days + (days === 1 ? ' day' : ' days'), 'sa loob ng ' + days + ' araw');
      $('#lbar').style.width = Math.round(100 * (1 - days / span)) + '%';
      $('#ldue').textContent = fmtDate(due);
      var fam = Number(imp.families || 0), loans = Number(imp.loans_funded || 0);
      $('#limpact').hidden = !(fam > 0);
      $('#limpact').innerHTML = '<b>' + T('You helped ' + fam + (fam === 1 ? ' family' : ' families'), 'Nakatulong ka sa ' + fam + ' pamilya') + '</b> · ' + T(loans + (loans === 1 ? ' loan funded' : ' loans funded'), loans + ' loan na napondohan');
      $('#lhist').hidden = !pays.length;
      $('#lpays').innerHTML = pays.map(function(p){
        return '<li><span>' + esc(fmtDate(new Date(p.paid_on + 'T00:00:00'))) + (p.note ? ' · ' + esc(p.note) : '') + '</span><b>' + esc(money(p.amount, cur)) + '</b></li>';
      }).join('');
      var set = first ? countUp : function(el, to, fmt){ el.textContent = fmt(to); };
      set($('#lcap'), Math.round(Number(L.principal)), function(v){ return money(v, cur); });
      $('#learned').textContent = money(paid, cur);
      first = false;
    }
    window.onArigatoLang = render; render();
    $('#lout2').onclick = out;
    show('l2');
  }

  window.ArigatoFlow = { apply: apply, vouch: vouch, lender: lender, FEE_RATE: FEE_RATE };
})();
