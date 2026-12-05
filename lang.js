(function () {
  var KEY = 'arigato-lang';
  function pick() {
    var q = new URLSearchParams(location.search).get('lang');
    if (q === 'fil' || q === 'en') return q;
    try { var s = localStorage.getItem(KEY); if (s) return s; } catch (e) {}
    return (navigator.language || '').toLowerCase().indexOf('fil') === 0 || (navigator.language || '').toLowerCase().indexOf('tl') === 0 ? 'fil' : 'en';
  }
  function apply(lang) {
    document.documentElement.lang = lang === 'fil' ? 'fil' : 'en';
    document.querySelectorAll('[data-' + lang + ']').forEach(function (el) { el.innerHTML = el.getAttribute('data-' + lang); });
    document.querySelectorAll('[data-set-lang]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-set-lang') === lang)); });
    try { localStorage.setItem(KEY, lang); } catch (e) {}
    if (window.onArigatoLang) window.onArigatoLang();
  }
  document.querySelectorAll('[data-set-lang]').forEach(function (b) {
    b.addEventListener('click', function () { apply(b.getAttribute('data-set-lang')); });
  });
  var l = pick(); if (l !== 'en') apply(l);
})();
