/* Arigato web flow: borrower apply (apply.html) and guarantor vouch (v.html). */
(function(){
  var cfg = window.ARIGATO || {};
  var live = !!(cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase);
  var sb = live ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey) : null;
  var KEY = 'arigato-apply-draft';
  function $(s){ return document.querySelector(s); }
  function fil(){ return document.documentElement.lang === 'fil'; }
  function T(en, f){ return fil() ? f : en; }
  function save(d){ try{ localStorage.setItem(KEY, JSON.stringify(d)); }catch(e){} }
  function load(){ try{ return JSON.parse(localStorage.getItem(KEY)||'{}'); }catch(e){ return {}; } }
  function peso(n){ return '₱' + Number(n).toLocaleString('en-PH'); }
  var PURPOSE = {medical:['Medical','Medikal'],school:['School','Eskuwela'],bills:['Bills','Bayarin'],family:['Family need','Pangangailangan ng pamilya'],other:['Other','Iba pa']};
  function purposeText(p){ var x = PURPOSE[p]||PURPOSE.other; return T(x[0], x[1]); }
  function show(id, total){
    document.querySelectorAll('.step').forEach(function(s){ s.hidden = s.id !== id; });
    var n = parseInt((document.getElementById(id)||{}).dataset ? document.getElementById(id).dataset.n : 0, 10) || 0;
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

  /* ---------- Borrower ---------- */
  async function apply(){
    var d = load();
    // Prefill from the Messenger assistant's button: apply.html?amount=2000&purpose=bills
    var qs = new URLSearchParams(location.search);
    if (['1000','2000','3000','5000'].indexOf(qs.get('amount')) > -1) d.amount = +qs.get('amount');
    if (PURPOSE.hasOwnProperty(qs.get('purpose'))) d.purpose = qs.get('purpose');
    function syncNext(){
      var a = document.querySelector('input[name=amount]:checked'), p = document.querySelector('input[name=purpose]:checked');
      $('#s1next').disabled = !(a && p);
    }
    document.querySelectorAll('input[name=amount],input[name=purpose]').forEach(function(i){
      if (d.amount && i.name==='amount' && i.value==String(d.amount)) i.checked = true;
      if (d.purpose && i.name==='purpose' && i.value==d.purpose) i.checked = true;
      i.addEventListener('change', syncNext);
    });
    syncNext();
    $('#s1next').onclick = function(){
      d.amount = +document.querySelector('input[name=amount]:checked').value;
      d.purpose = document.querySelector('input[name=purpose]:checked').value; save(d);
      show(user ? 's3' : 's2');
    };
    if (!live) { notLive(); return; }
    var user = (await sb.auth.getUser()).data.user;
    if (user) {
      var open = await sb.from('requests').select('*').order('created_at', {ascending:false}).limit(1);
      if (open.data && open.data[0] && ['waiting','vouched','approved','sent'].indexOf(open.data[0].status) > -1) { done(open.data[0]); return; }
    }
    show(user && d.amount && d.purpose ? 's3' : 's1');
    document.querySelectorAll('[data-back]').forEach(function(b){ b.onclick = function(){ show(b.dataset.back); }; });
    var meta = (user && user.user_metadata) || {};
    var first = (meta.full_name || meta.name || '').split(' ')[0];
    if (first) $('#bname').value = d.bname || first;
    ['bname','gnum','gname','guar'].forEach(function(k){ if (d[k]) $('#'+k).value = d[k]; });
    $('#s3next').onclick = function(){
      var num = $('#gnum').value.replace(/\D/g,''); if (num.indexOf('63')===0) num = '0'+num.slice(2);
      if (!/^09\d{9}$/.test(num)) { $('#e3').textContent = T('Enter an 11-digit GCash number that starts with 09.','Ilagay ang 11-digit na GCash number na nagsisimula sa 09.'); return; }
      if ($('#gname').value.trim().length < 2 || !$('#bname').value.trim()) { $('#e3').textContent = T('Fill in your first name and the name on your GCash account.','Ilagay ang first name mo at ang pangalan sa GCash account.'); return; }
      d.gnum = num; d.gname = $('#gname').value.trim(); d.bname = $('#bname').value.trim(); save(d); $('#e3').textContent=''; show('s4');
    };
    $('#ok4').onchange = function(){ $('#send').disabled = !($('#ok4').checked && $('#guar').value.trim()); };
    $('#guar').oninput = $('#ok4').onchange;
    $('#send').onclick = async function(){
      $('#send').disabled = true; d.guar = $('#guar').value.trim(); save(d);
      var r = await sb.from('requests').insert({
        borrower_first_name: d.bname, amount: d.amount, purpose: d.purpose,
        gcash_number: d.gnum, gcash_name: d.gname, guarantor_first_name: d.guar
      }).select().single();
      if (r.error) { $('#e4').textContent = T('Something went wrong. Please try again, or message us.','May mali. Subukan ulit, o i-message kami.'); $('#send').disabled = false; return; }
      try{ localStorage.removeItem(KEY); }catch(e){}
      done(r.data);
    };
  }
  function done(r){
    window.onArigatoLang = function(){ done(r); };
    var link = location.origin + '/v.html?c=' + r.code;
    var msg = T('Hi ' + r.guarantor_first_name + ', I asked Arigato for an emergency loan of ' + peso(r.amount) + '. Can you vouch for me? It takes a minute: ',
                'Hi ' + r.guarantor_first_name + ', humingi ako sa Arigato ng emergency loan na ' + peso(r.amount) + '. Puwede mo ba akong i-vouch? Isang minuto lang: ');
    $('#link').textContent = link;
    $('#wa').href = 'https://wa.me/?text=' + encodeURIComponent(msg + link);
    $('#viber').href = 'viber://forward?text=' + encodeURIComponent(msg + link);
    $('#fbm').href = 'fb-messenger://share/?link=' + encodeURIComponent(link);
    $('#copy').onclick = function(){ try{ navigator.clipboard.writeText(msg + link); $('#copy').textContent = T('Copied ✓','Nakopya ✓'); }catch(e){} };
    if (navigator.share) { $('#native').hidden = false; $('#native').onclick = function(){ navigator.share({ text: msg, url: link }); }; }
    var st = $('#st'), s = r.status;
    var txt = {
      waiting: [T('Waiting for ' + r.guarantor_first_name + ' to vouch','Hinihintay si ' + r.guarantor_first_name), 'wait'],
      vouched: [T(r.guarantor_first_name + ' vouched for you ✓ Our team checks it next, then messages you the total before any money is sent.', 'Nag-vouch si ' + r.guarantor_first_name + ' ✓ Susuriin ito ng team, saka ka imemessage ng kabuuan bago ipadala ang pera.'), 'ok'],
      approved: [T('Approved ✓ Check Messenger for your total and due date.','Aprubado ✓ Tingnan ang Messenger para sa kabuuan at due date.'), 'ok'],
      sent: [T('Sent to your GCash ✓','Naipadala sa GCash mo ✓'), 'ok']
    }[s] || [T('This request has ended.','Tapos na ang request na ito.'), 'no'];
    st.textContent = peso(r.amount) + ' · ' + txt[0]; st.className = 'status ' + txt[1];
    $('#sharewrap').hidden = s !== 'waiting';
    show('s5');
    linkMessenger();
  }
  // "Questions? Message us" carries a one-time token so the Messenger assistant can see this request.
  async function linkMessenger(){
    var a = document.querySelector('#s5 a[href*="m.me/joinarigato"]');
    if (!a || !live || a.dataset.linked) return;
    try {
      var t = await sb.rpc('messenger_link_token');
      if (t.data && /^[a-f0-9]{32}$/.test(t.data)) { a.href = 'https://m.me/joinarigato?ref=link_' + t.data; a.dataset.linked = '1'; }
    } catch(e) {}
  }

  /* ---------- Guarantor ---------- */
  async function vouch(){
    var code = new URLSearchParams(location.search).get('c') || '';
    if (!live) { notLive(); return; }
    var pv = await sb.rpc('request_preview', { p_code: code });
    var r = pv.data && pv.data[0];
    window.onArigatoLang = function(){ if (r) render(); };
    if (!r) { $('#g-title').textContent = T('This link isn’t valid.','Hindi valid ang link na ito.'); show('g0'); return; }
    function render(){
    $('#g-title').textContent = T(r.borrower_first_name + ' asked you to vouch for ' + peso(r.amount), 'Hiniling ni ' + r.borrower_first_name + ' na i-vouch mo ang ' + peso(r.amount));
    $('#g-purpose').textContent = T('Emergency loan · ' + purposeText(r.purpose) + ' · paid back in 30 days', 'Emergency loan · ' + purposeText(r.purpose) + ' · babayaran sa loob ng 30 araw');
    document.querySelectorAll('.bn').forEach(function(e){ e.textContent = r.borrower_first_name; });
    }
    render();
    if (r.status !== 'waiting' || r.expired) { finish(r.expired ? 'expired' : r.status); return; }
    var user = (await sb.auth.getUser()).data.user;
    show(user ? 'g2' : 'g1');
    $('#okv').onchange = function(){ $('#yes').disabled = !$('#okv').checked; };
    async function decide(v){
      $('#yes').disabled = true; $('#no').disabled = true;
      var res = await sb.rpc('decide', { p_code: code, p_vouch: v });
      if (res.error) {
        var m = res.error.message || '';
        $('#ge').textContent = m.indexOf('same_person') > -1 ? T('You can’t vouch for your own request.','Hindi mo puwedeng i-vouch ang sarili mong request.')
          : m.indexOf('too_many_active') > -1 ? T('You’re already vouching for 3 people. Wait until one is repaid.','May 3 ka nang vina-vouch. Hintayin munang mabayaran ang isa.')
          : T('Something went wrong. Please try again.','May mali. Subukan ulit.');
        $('#no').disabled = false; $('#okv').onchange(); return;
      }
      finish(res.data);
    }
    $('#yes').onclick = function(){ decide(true); };
    $('#no').onclick = function(){ decide(false); };
  }
  function finish(s){
    var m = {
      vouched: T('Thank you ✓ We’ll message you once when the money is sent and once when it’s repaid.','Salamat ✓ Imemessage ka namin kapag naipadala ang pera at kapag nabayaran na.'),
      declined: T('Done. We let them know the request ended. No reason needed.','Tapos na. Sasabihin namin na natapos ang request. Hindi kailangan ng dahilan.'),
      expired: T('This request expired after 3 days.','Nag-expire ang request na ito pagkalipas ng 3 araw.')
    }[s] || T('This request has already been answered.','Nasagot na ang request na ito.');
    $('#g-done').textContent = m; show('g3');
  }

  window.ArigatoFlow = { apply: apply, vouch: vouch };
})();
