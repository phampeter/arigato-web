/* Arigato family credit line: OFW sets up lines (family.html), family accepts (join.html) and draws (draw.html).
   Same patterns as flow.js. Every limit is enforced again in supabase/schema.sql; the browser only guides. */
(function(){
  var cfg = window.ARIGATO || {};
  var live = !!(cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase);
  var sb = live ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey) : null;
  var CAPS = [1000, 2000, 3000, 5000];
  var OPEN = ['needs_ok','queued','sent','late'];
  function $(s){ return document.querySelector(s); }
  function fil(){ return document.documentElement.lang === 'fil'; }
  function T(en, f){ return fil() ? f : en; }
  function peso(n){ return '₱' + Number(n).toLocaleString('en-PH'); }
  function day(d){ return new Date(d).toLocaleDateString(fil() ? 'fil-PH' : 'en-PH', { day:'numeric', month:'short', year:'numeric' }); }
  var PURPOSE = {medical:['Medical','Medikal'],school:['School','Eskuwela'],bills:['Bills','Bayarin'],family:['Family need','Pangangailangan ng pamilya'],other:['Other','Iba pa']};
  function purposeText(p){ var x = PURPOSE[p]||PURPOSE.other; return T(x[0], x[1]); }
  /* el('p', 'cls', 'text') builds a node; text always goes in as text, never HTML. */
  function el(tag, cls, text){ var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  /* Static two-language label that lang.js can switch on its own. Never pass user data here. */
  function lab(tag, cls, en, f){ var e = el(tag, cls, T(en, f)); e.setAttribute('data-en', en); e.setAttribute('data-fil', f); return e; }
  function show(id){
    document.querySelectorAll('.step').forEach(function(s){ s.hidden = s.id !== id; });
    var n = parseInt(document.getElementById(id).dataset.n, 10) || 0;
    var p = $('.prog'); if (p) p.hidden = n === 0;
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
  function notLive(){
    var c = $('#closed'); if (c) c.hidden = false;
    document.querySelectorAll('.step').forEach(function(s){ s.hidden = true; });
    var p = $('.prog'); if (p) p.hidden = true;
  }
  function errText(m, owner){
    m = m || ''; owner = owner || T('your relative','ang kamag-anak mo');
    var map = {
      consent_required: [T('Please tick the box to agree first.','I-tsek muna ang kahon para pumayag.')],
      max_three: [T('You can back up to 3 people at once.','Hanggang 3 tao lang ang puwede mong suportahan nang sabay.')],
      same_person: [T('This is your own link. Send it to your family member instead.','Sarili mong link ito. Ipadala ito sa kapamilya mo.')],
      already_used: [T('This link was already used.','Nagamit na ang link na ito.')],
      expired: [T('This link has expired. Ask for a new one.','Nag-expire na ang link na ito. Humingi ng bago.')],
      has_line: [T('You already have a credit line.','May credit line ka na.')],
      gcash_in_use: [T('This GCash number is already linked to another credit line. Message us if that’s wrong.','Naka-link na ang GCash number na ito sa ibang credit line. I-message kami kung mali ito.')],
      line_not_active: [T(owner + ' has paused this credit line.','Naka-pause ni ' + owner + ' ang credit line na ito.')],
      open_draw: [T('You already have a loan open. Pay it back first.','May bukas ka pang loan. Bayaran muna ito.')],
      over_cap: [T('That’s more than your limit.','Lampas iyan sa limit mo.')],
      owner_unverified: [T('We’re still checking ' + owner + '’s details. We’ll message you when you can borrow.','Sinusuri pa namin ang detalye ni ' + owner + '. Imemessage ka namin kapag puwede ka nang humiram.')],
      owner_at_limit: [T(owner + ' is already backing 3 people right now. Try again after one is repaid.','May 3 nang sinusuportahan si ' + owner + ' ngayon. Subukan ulit kapag may nakabayad na.')],
      consent_stale: [T('Ask ' + owner + ' to open Arigato and re-confirm your credit line.','Hilingin kay ' + owner + ' na buksan ang Arigato at i-reconfirm ang credit line mo.')]
    };
    for (var k in map) if (m.indexOf(k) > -1) return map[k][0];
    return T('Something went wrong. Please try again, or message us.','May mali. Subukan ulit, o i-message kami.');
  }
  function shareRow(msg, link){
    var w = el('div', 'share');
    var fbm = el('a', null, 'Messenger'); fbm.href = 'fb-messenger://share/?link=' + encodeURIComponent(link);
    var wa = el('a', null, 'WhatsApp'); wa.href = 'https://wa.me/?text=' + encodeURIComponent(msg + link); wa.target = '_blank'; wa.rel = 'noopener';
    var vb = el('a', null, 'Viber'); vb.href = 'viber://forward?text=' + encodeURIComponent(msg + link);
    var cp = lab('button', null, 'Copy', 'Kopyahin'); cp.type = 'button';
    cp.onclick = function(){ try{ navigator.clipboard.writeText(msg + link); cp.textContent = T('Copied ✓','Nakopya ✓'); }catch(e){} };
    w.append(fbm, wa, vb, cp);
    return w;
  }
  function inviteMsg(l){
    return T('Hi ' + l.member_first_name + ', I set aside up to ' + peso(l.cap) + ' for you on Arigato for emergencies. Accept it here so it’s ready when you need it: ',
             'Hi ' + l.member_first_name + ', naglaan ako ng hanggang ' + peso(l.cap) + ' para sa iyo sa Arigato para sa emergency. Tanggapin dito para handa kapag kailangan mo: ');
  }
  function inviteLink(l){ return location.origin + '/join.html?c=' + encodeURIComponent(l.code); }
  function capChoices(name, selected, max){
    var w = el('div', 'choices'); w.setAttribute('role', 'radiogroup');
    CAPS.forEach(function(c){
      var l = el('label', 'choice'), i = el('input'); i.type = 'radio'; i.name = name; i.value = c;
      if (c === selected) i.checked = true; if (max != null && c > max) i.disabled = true;
      l.append(i, el('span', null, peso(c))); w.append(l);
    });
    return w;
  }
  function askText(a, cap){
    if (a === 0) return T('Asks you before every loan','Tinatanong ka bago ang bawat loan');
    if (a >= cap) return T('Doesn’t ask you first; tells you after','Hindi ka muna tatanungin; sasabihan ka pagkatapos');
    return T('Asks you first above ' + peso(a),'Tatanungin ka muna kapag lampas ' + peso(a));
  }

  /* ---------- OFW: set up lines and manage them ---------- */
  async function family(){
    if (!live) { notLive(); return; }
    var user = (await sb.auth.getUser()).data.user;
    if (!user) { show('f1'); return; }
    var lines = [], draws = [], members = [], created = [];
    var meta = user.user_metadata || {};
    async function refresh(){
      var a = await sb.from('credit_lines').select('*').order('created_at', { ascending: true });
      var b = await sb.from('draws').select('*').order('created_at', { ascending: false });
      lines = (a.data || []).filter(function(l){ return l.owner_id === user.id && l.status !== 'revoked'; });
      draws = (b.data || []).filter(function(d){ return d.owner_id === user.id; });
    }
    await refresh();
    document.querySelectorAll('[data-back]').forEach(function(b){ b.onclick = function(){ show(b.dataset.back); }; });

    function room(){ return 3 - lines.length; }
    function setup(){
      members = [{ first_name: '', cap: 5000 }];
      if (!$('#oname').value) $('#oname').value = (lines[0] && lines[0].owner_first_name) || (meta.full_name || meta.name || '').split(' ')[0] || '';
      renderMems(); show('f2');
    }
    function syncMems(){
      document.querySelectorAll('#mems .mem').forEach(function(row, i){
        members[i].first_name = row.querySelector('input.field').value;
        var c = row.querySelector('input[type=radio]:checked'); members[i].cap = c ? +c.value : 0;
      });
    }
    function renderMems(){
      var box = $('#mems'); box.textContent = '';
      members.forEach(function(m, i){
        var row = el('div', 'mem');
        var id = 'mn' + i;
        var l = lab('label', 'lbl', 'Family member’s first name', 'First name ng kapamilya'); l.htmlFor = id;
        var inp = el('input', 'field'); inp.id = id; inp.maxLength = 40; inp.placeholder = i === 0 ? 'Mama' : (i === 1 ? 'Jun' : 'Lola'); inp.value = m.first_name;
        row.append(l, inp, lab('span', 'lbl', 'Can borrow up to', 'Puwedeng humiram hanggang'), capChoices('cap' + i, m.cap));
        if (members.length > 1) {
          var rm = lab('button', 'rm', 'Remove', 'Alisin'); rm.type = 'button';
          rm.onclick = function(){ syncMems(); members.splice(i, 1); renderMems(); };
          row.append(rm);
        }
        box.append(row);
      });
      $('#addm').hidden = members.length >= room();
    }
    $('#addm').onclick = function(){ syncMems(); if (members.length < room()) { members.push({ first_name: '', cap: 5000 }); renderMems(); } };
    $('#f2next').onclick = function(){
      syncMems();
      var bad = !$('#oname').value.trim() || members.some(function(m){ return !m.first_name.trim() || !m.cap; });
      if (bad) { $('#e2').textContent = T('Fill in your first name, and a name and limit for each person.','Ilagay ang first name mo, at pangalan at limit ng bawat tao.'); return; }
      $('#e2').textContent = ''; renderSum(); show('f3');
    };
    function askVal(){ return +document.querySelector('input[name=ask]:checked').value; }
    function renderSum(){
      var s = $('#sum'); s.textContent = '';
      members.forEach(function(m){
        var li = el('li'); li.append(el('b', null, m.first_name.trim()), el('span', null, T(' · up to ', ' · hanggang ') + peso(m.cap) + ' · ' + askText(askVal(), m.cap)));
        s.append(li);
      });
    }
    $('#ok3').onchange = function(){ $('#create').disabled = !$('#ok3').checked; };
    $('#create').onclick = async function(){
      $('#create').disabled = true;
      var r = await sb.rpc('create_lines', {
        p_owner_first_name: $('#oname').value.trim(),
        p_members: members.map(function(m){ return { first_name: m.first_name.trim(), cap: m.cap }; }),
        p_consent: true, p_confirm_above: askVal()
      });
      if (r.error) { $('#e3').textContent = errText(r.error.message); $('#create').disabled = false; return; }
      created = r.data || []; await refresh(); renderInvites(); show('f4');
    };
    function renderInvites(){
      var w = $('#invites'); w.textContent = '';
      created.forEach(function(l){
        var c = el('div', 'ln');
        c.append(el('h3', null, l.member_first_name), el('p', 'meta', T('Up to ', 'Hanggang ') + peso(l.cap)));
        var lk = inviteLink(l);
        c.append(el('div', 'linkbox', lk), shareRow(inviteMsg(l), lk));
        w.append(c);
      });
    }
    $('#todash').onclick = function(){ dash(); };
    $('#addmore').onclick = function(){ setup(); };

    function dash(){
      window.onArigatoLang = function(){ if (!$('#fd').hidden) dash(); else if (!$('#f4').hidden) renderInvites(); else if (!$('#f3').hidden) renderSum(); };
      var w = $('#lines'); w.textContent = '';
      var backing = 0;
      lines.forEach(function(l){
        var d = draws.filter(function(x){ return x.line_id === l.id; })[0];
        if (d && OPEN.indexOf(d.status) > -1) backing++;
        w.append(lineCard(l, d));
      });
      $('#dsub').textContent = T(lines.length + ' of 3 places used. We tell you each time someone borrows.',
                                 lines.length + ' sa 3 ang nagamit. Sasabihan ka namin tuwing may hihiram.');
      $('#addmore').hidden = room() < 1;
      show('fd');
    }
    function lineCard(l, d){
      var c = el('div', 'ln'), h = el('h3', null, l.member_first_name);
      var st = { invited: T('Invite sent, not accepted yet','Naipadala ang imbitasyon, hindi pa tinatanggap'),
                 active: T('Active','Aktibo'), paused: T('Paused. They can’t borrow until you resume.','Naka-pause. Hindi sila makakahiram hangga’t hindi mo itinutuloy.') }[l.status] || l.status;
      c.append(h, el('p', 'meta', T('Up to ', 'Hanggang ') + peso(l.cap) + ' · ' + st));
      if (l.member_gcash_name) c.append(el('p', 'meta', T('GCash name: ', 'Pangalan sa GCash: ') + l.member_gcash_name + T('. Not them? End this line.', '. Hindi siya? Tapusin ang line na ito.')));
      c.append(el('p', 'meta', askText(l.confirm_above, l.cap) + ' · ' + T('You agreed on ', 'Pumayag ka noong ') + day(l.owner_consent_at)));
      if (d && OPEN.indexOf(d.status) > -1) c.append(drawBox(l, d));
      var acts = el('div', 'acts');
      function act(en, f, fn){ var b = lab('button', 'mini', en, f); b.type = 'button'; b.onclick = fn; acts.append(b); return b; }
      if (l.status === 'invited') {
        var lk = inviteLink(l), sh = el('div', 'reshare'); sh.hidden = true;
        sh.append(el('div', 'linkbox', lk), shareRow(inviteMsg(l), lk));
        act('Send link again', 'Ipadala ulit ang link', function(){ sh.hidden = !sh.hidden; });
        c.append(sh);
      }
      if (l.status === 'active') act('Pause', 'I-pause', function(){ setLine(l, 'pause'); });
      if (l.status === 'paused') act('Resume', 'Ituloy', function(){ setLine(l, 'resume'); });
      var ed = editPanel(l);
      act('Change limit', 'Palitan ang limit', function(){ ed.hidden = !ed.hidden; });
      if (new Date(l.owner_consent_at) < Date.now() - 150 * 864e5) act('Re-confirm', 'I-reconfirm', async function(){ var r = await sb.rpc('reconfirm_line', { p_line: l.id }); if (r.error) { $('#ed').textContent = errText(r.error.message); return; } await refresh(); dash(); });
      act('End', 'Tapusin', function(){
        if (window.confirm(T('End ' + l.member_first_name + '’s credit line? They won’t be able to borrow. A loan already sent still needs to be paid back.',
                             'Tapusin ang credit line ni ' + l.member_first_name + '? Hindi na sila makakahiram. Kailangan pa ring bayaran ang loan na naipadala na.'))) setLine(l, 'revoke');
      });
      c.append(acts, ed);
      return c;
    }
    function drawBox(l, d){
      var b = el('div', 'box');
      var expired = d.status === 'needs_ok' && d.ok_expires_at && new Date(d.ok_expires_at) < Date.now();
      var txt = {
        needs_ok: T(l.member_first_name + ' wants to borrow ' + peso(d.amount) + ' for ' + purposeText(d.purpose).toLowerCase() + '. OK to send?',
                    'Gustong humiram ni ' + l.member_first_name + ' ng ' + peso(d.amount) + ' para sa ' + purposeText(d.purpose).toLowerCase() + '. OK bang ipadala?'),
        queued: T(peso(d.amount) + ' · ' + purposeText(d.purpose) + ' · being sent now', peso(d.amount) + ' · ' + purposeText(d.purpose) + ' · ipinapadala na'),
        sent: T(peso(d.amount) + ' · ' + purposeText(d.purpose) + ' · sent, due ' + day(d.due_at), peso(d.amount) + ' · ' + purposeText(d.purpose) + ' · naipadala, due ' + day(d.due_at)),
        late: T(peso(d.amount) + ' · late. We’ll message you about what’s due.', peso(d.amount) + ' · late na. Imemessage ka namin tungkol sa utang.')
      }[d.status];
      if (expired) txt = T('A request for ' + peso(d.amount) + ' ended after 24 hours without an answer.', 'Natapos ang request na ' + peso(d.amount) + ' pagkalipas ng 24 oras nang walang sagot.');
      b.append(el('b', null, txt));
      if (d.status === 'needs_ok' && !expired) {
        var ok = el('button', 'primary', '✓ ' + T('OK, send it', 'OK, ipadala')); ok.type = 'button'; ok.style.marginTop = '12px';
        var no = lab('button', 'secondary', 'Not now', 'Hindi muna'); no.type = 'button';
        async function go(v){ ok.disabled = no.disabled = true; var r = await sb.rpc('confirm_draw', { p_draw: d.id, p_ok: v }); if (r.error) { $('#ed').textContent = errText(r.error.message); ok.disabled = no.disabled = false; return; } await refresh(); dash(); }
        ok.onclick = function(){ go(true); }; no.onclick = function(){ go(false); };
        b.append(ok, no);
      }
      return b;
    }
    function editPanel(l){
      var p = el('div', 'edit'); p.hidden = true;
      var ch = capChoices('ec' + l.id, l.cap);
      var cb = el('label', 'check'), i = el('input'); i.type = 'checkbox';
      cb.append(i, lab('span', null, 'Raising the limit: I agree to the same terms for the new amount.', 'Pagtaas ng limit: pumapayag ako sa parehong tuntunin para sa bagong halaga.'));
      var sv = lab('button', 'mini', 'Save', 'I-save'); sv.type = 'button';
      sv.onclick = async function(){
        var c = p.querySelector('input[type=radio]:checked'); if (!c) return;
        var r = await sb.rpc('edit_line', { p_line: l.id, p_cap: +c.value, p_confirm_above: l.confirm_above, p_consent: i.checked });
        if (r.error) { $('#ed').textContent = errText(r.error.message); return; }
        $('#ed').textContent = ''; await refresh(); dash();
      };
      p.append(ch, cb, sv);
      return p;
    }
    async function setLine(l, a){
      var r = await sb.rpc('set_line', { p_line: l.id, p_action: a });
      if (r.error) { $('#ed').textContent = errText(r.error.message); return; }
      $('#ed').textContent = ''; await refresh();
      if (lines.length) dash(); else setup();
    }

    if (lines.length) dash(); else setup();
  }

  /* ---------- Family member: accept the invite ---------- */
  async function join(){
    var code = new URLSearchParams(location.search).get('c') || '';
    if (!live) { notLive(); return; }
    var pv = await sb.rpc('line_preview', { p_code: code });
    var p = pv.data && pv.data[0];
    $('#jhead').hidden = false;
    var cur = null;
    function render(){
      if (!p) { $('#j-title').textContent = T('This link isn’t valid.','Hindi valid ang link na ito.'); $('#j-sub').textContent = ''; return; }
      $('#j-title').textContent = T(p.owner_first_name + ' set aside up to ' + peso(p.cap) + ' for you', 'Naglaan si ' + p.owner_first_name + ' ng hanggang ' + peso(p.cap) + ' para sa iyo');
      $('#j-sub').textContent = T('For emergencies. Borrow when you need it and pay it back in 30 days.', 'Para sa emergency. Humiram kapag kailangan mo at bayaran sa loob ng 30 araw.');
      document.querySelectorAll('.on').forEach(function(e){ e.textContent = p.owner_first_name; });
      if (cur === 'j3') done();
      if (cur === 'j0') bad();
    }
    window.onArigatoLang = render;
    render();
    function done(){ cur = 'j3'; $('#j-done').textContent = T('You’re set ✓ Up to ' + peso(p.cap) + ' from ' + p.owner_first_name + ', ready when you need it.', 'Handa na ✓ Hanggang ' + peso(p.cap) + ' mula kay ' + p.owner_first_name + ', handa kapag kailangan mo.'); show('j3'); }
    function bad(){
      cur = 'j0';
      $('#j-sub').textContent = p.expired ? T('This link has expired. Ask ' + p.owner_first_name + ' to send a new one.','Nag-expire na ang link. Hilingin kay ' + p.owner_first_name + ' na magpadala ng bago.')
        : p.status === 'paused' ? T(p.owner_first_name + ' paused this credit line.','Naka-pause ni ' + p.owner_first_name + ' ang credit line na ito.')
        : p.status === 'revoked' ? T('This credit line has ended.','Natapos na ang credit line na ito.')
        : T('This link was already used.','Nagamit na ang link na ito.');
      show('j0');
    }
    if (!p) { show('j0'); return; }
    var user = (await sb.auth.getUser()).data.user;
    if (user) {
      var mine = await sb.from('credit_lines').select('*').eq('code', code);
      if (mine.data && mine.data[0] && mine.data[0].member_id === user.id) { done(); return; }
    }
    if (p.status !== 'invited' || p.expired) { bad(); return; }
    if (!user) { show('j1'); return; }
    var meta = user.user_metadata || {};
    if (!$('#gname').value) $('#gname').value = meta.full_name || meta.name || '';
    show('j2');
    $('#okj').onchange = function(){ $('#accept').disabled = !$('#okj').checked; };
    $('#accept').onclick = async function(){
      var num = $('#gnum').value.replace(/\D/g,''); if (num.indexOf('63')===0) num = '0'+num.slice(2);
      if (!/^09\d{9}$/.test(num)) { $('#ej').textContent = T('Enter an 11-digit GCash number that starts with 09.','Ilagay ang 11-digit na GCash number na nagsisimula sa 09.'); return; }
      if ($('#gname').value.trim().length < 2) { $('#ej').textContent = T('Enter the name on your GCash account.','Ilagay ang pangalan sa GCash account mo.'); return; }
      $('#accept').disabled = true; $('#ej').textContent = '';
      var r = await sb.rpc('accept_line', { p_code: code, p_gcash_number: num, p_gcash_name: $('#gname').value.trim(), p_consent: true });
      if (r.error) { $('#ej').textContent = errText(r.error.message, p.owner_first_name); $('#accept').disabled = false; return; }
      done();
    };
  }

  /* ---------- Family member: borrow and see status ---------- */
  async function draw(){
    if (!live) { notLive(); return; }
    var user = (await sb.auth.getUser()).data.user;
    if (!user) { show('d0'); return; }
    var L, tier = 1, fees = {}, last = null, view = 'd1';
    async function load(){
      var a = await sb.from('credit_lines').select('*').order('created_at', { ascending: false });
      L = (a.data || []).filter(function(l){ return l.member_id === user.id && l.status !== 'revoked'; })[0];
      if (!L) return;
      var m = await sb.from('line_members').select('*').eq('line_id', L.id);
      if (m.data && m.data[0]) tier = m.data[0].tier;
      var f = await sb.from('fee_schedule').select('*');
      (f.data || []).forEach(function(r){ fees[r.amount] = r.fee; });
      var d = await sb.from('draws').select('*').eq('line_id', L.id).order('created_at', { ascending: false }).limit(1);
      last = d.data && d.data[0] || null;
    }
    await load();
    if (!L) { show('dn'); return; }
    var max = Math.min(L.cap, tier > 0 ? 5000 : 0);
    function terms(){
      var a = document.querySelector('input[name=amount]:checked'), box = $('#d-terms');
      var amt = a ? +a.value : 0;
      if (amt && fees[amt] != null) {
        box.textContent = T('Total to pay back: ' + peso(amt + fees[amt]) + ', due 30 days after it’s sent.', 'Kabuuang babayaran: ' + peso(amt + fees[amt]) + ', due 30 araw matapos itong maipadala.');
      } else {
        box.textContent = T('Before any money is sent, we show you the total to pay back and the due date. Nothing is sent until you say yes.',
                            'Bago ipadala ang pera, ipapakita namin ang kabuuang babayaran at ang due date. Walang ipapadala hangga’t hindi ka pumapayag.');
      }
      if (amt > L.confirm_above) box.append(el('p', 'hint', T(L.owner_first_name + ' taps OK first for this amount (they have 24 hours).', 'Magbibigay muna ng OK si ' + L.owner_first_name + ' para sa halagang ito (may 24 oras sila).')));
    }
    function sync(){
      terms();
      var a = document.querySelector('input[name=amount]:checked'), p = document.querySelector('input[name=purpose]:checked');
      $('#go').disabled = !(a && p && $('#okd').checked);
    }
    function form(){
      view = 'd1';
      $('#d-kick').textContent = T('From ' + L.owner_first_name + ' · up to ' + peso(max), 'Mula kay ' + L.owner_first_name + ' · hanggang ' + peso(max));
      $('#d-sub').textContent = L.confirm_above >= L.cap ? T(L.owner_first_name + ' is told each time you borrow. You pay it back in 30 days.', 'Sasabihan si ' + L.owner_first_name + ' tuwing hihiram ka. Babayaran mo ito sa loob ng 30 araw.')
        : L.confirm_above === 0 ? T(L.owner_first_name + ' taps OK before any money goes out. You pay it back in 30 days.', 'Magbibigay muna ng OK si ' + L.owner_first_name + ' bago lumabas ang pera. Babayaran mo ito sa loob ng 30 araw.')
        : T('Up to ' + peso(L.confirm_above) + ' goes out without waiting. You pay it back in 30 days.', 'Hanggang ' + peso(L.confirm_above) + ', tuloy-tuloy nang walang hinihintay. Babayaran mo ito sa loob ng 30 araw.');
      var sel = document.querySelector('input[name=amount]:checked'), keep = sel ? +sel.value : 0;
      var amts = $('#amts'); amts.textContent = '';
      CAPS.forEach(function(c){
        var l = el('label', 'choice'), i = el('input'); i.type = 'radio'; i.name = 'amount'; i.value = c;
        if (c > max) i.disabled = true; if (c === keep && c <= max) i.checked = true;
        i.onchange = sync; l.append(i, el('span', null, peso(c))); amts.append(l);
      });
      document.querySelectorAll('input[name=purpose]').forEach(function(i){ i.onchange = sync; });
      $('#okd').onchange = sync;
      sync(); show('d1');
    }
    function stopped(msg){ view = 'stop'; var s = $('#d-st'); s.textContent = msg; s.className = 'status no'; $('#d-next').textContent = ''; $('#again').hidden = true; show('d2'); }
    function status(d){
      view = 'd2'; last = d;
      var who = L.owner_first_name, st = d.status;
      if (st === 'needs_ok' && d.ok_expires_at && new Date(d.ok_expires_at) < Date.now()) st = 'expired';
      var due = d.due_at ? day(d.due_at) : '';
      var m = {
        needs_ok: [T('Waiting for ' + who + ' to tap OK', 'Hinihintay ang OK ni ' + who), 'wait',
                   T('We asked ' + who + ' about ' + peso(d.amount) + '. If they don’t answer in 24 hours, the request ends and you can ask for a smaller amount.', 'Tinanong namin si ' + who + ' tungkol sa ' + peso(d.amount) + '. Kapag hindi sila sumagot sa loob ng 24 oras, matatapos ang request at puwede kang humingi ng mas maliit.')],
        queued: [T(peso(d.amount) + ' · request received ✓', peso(d.amount) + ' · natanggap ang request ✓'), 'ok',
                 d.total ? T('We send it to your GCash next. You pay back ' + peso(d.total) + ' within 30 days.', 'Ipapadala namin ito sa GCash mo. Babayaran mo ang ' + peso(d.total) + ' sa loob ng 30 araw.')
                         : T('Next, we message you on Messenger with the total to pay back and the due date. The money goes to your GCash after you say yes.', 'Susunod, imemessage ka namin sa Messenger ng kabuuang babayaran at due date. Ipapadala sa GCash mo ang pera kapag pumayag ka.')],
        sent: [T(peso(d.amount) + ' sent to your GCash ✓', 'Naipadala ang ' + peso(d.amount) + ' sa GCash mo ✓'), 'ok',
               T('Pay back ' + (d.total ? peso(d.total) + ' ' : '') + 'by ' + due + '. ' + who + ' is told when it’s repaid.', 'Bayaran ' + (d.total ? 'ang ' + peso(d.total) + ' ' : '') + 'bago ang ' + due + '. Sasabihan si ' + who + ' kapag nabayaran na.')],
        late: [T('Your payment is late', 'Late na ang bayad mo'), 'no',
               T('Please pay as soon as you can, or message us if you need help. ' + who + ' has been told.', 'Magbayad agad hangga’t kaya, o i-message kami kung kailangan mo ng tulong. Nasabihan na si ' + who + '.')],
        declined: [T(who + ' said not now', 'Sabi ni ' + who + ', hindi muna'), 'no', T('No money was sent. You can ask for a smaller amount.', 'Walang naipadalang pera. Puwede kang humingi ng mas maliit.')],
        expired: [T(who + ' didn’t answer in 24 hours', 'Hindi sumagot si ' + who + ' sa loob ng 24 oras'), 'no', T('No money was sent. You can try again.', 'Walang naipadalang pera. Puwede kang sumubok ulit.')],
        cancelled: [T('This request was stopped', 'Itinigil ang request na ito'), 'no', T('No money was sent.', 'Walang naipadalang pera.')]
      }[st];
      var s = $('#d-st'); s.textContent = m[0]; s.className = 'status ' + m[1];
      $('#d-next').textContent = m[2];
      $('#again').hidden = ['declined','expired','cancelled'].indexOf(st) < 0 || L.status !== 'active';
      show('d2');
    }
    function route(){
      if (L.status === 'paused') return stopped(T(L.owner_first_name + ' paused your credit line. Message them or us if you need help.', 'Naka-pause ni ' + L.owner_first_name + ' ang credit line mo. I-message sila o kami kung kailangan mo ng tulong.'));
      if (tier < 1) return stopped(T('Your credit line is on hold after a late payment. Message us to talk about it.', 'Naka-hold ang credit line mo dahil sa late na bayad. I-message kami para pag-usapan.'));
      if (last && ['needs_ok','queued','sent','late'].indexOf(last.status) > -1) return status(last);
      if (last && ['declined','expired','cancelled'].indexOf(last.status) > -1 && view !== 'd1') return status(last);
      form();
    }
    window.onArigatoLang = function(){ if (view === 'd1') form(); else if (last && view === 'd2') status(last); else route(); };
    $('#again').onclick = function(){ form(); };
    $('#go').onclick = async function(){
      $('#go').disabled = true; $('#ed').textContent = '';
      var r = await sb.rpc('draw', { p_line: L.id, p_amount: +document.querySelector('input[name=amount]:checked').value,
                                     p_purpose: document.querySelector('input[name=purpose]:checked').value, p_consent: true });
      if (r.error) { $('#ed').textContent = errText(r.error.message, L.owner_first_name); sync(); return; }
      status(r.data);
    };
    view = 'init'; route();
  }

  window.ArigatoCredit = { family: family, join: join, draw: draw };
})();
