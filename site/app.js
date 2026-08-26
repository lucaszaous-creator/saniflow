/* =========================================================
   SANIFLOW — Interações
   ========================================================= */
(function () {
  'use strict';

  var slow = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $  = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };

  /* ── 1. CABEÇALHO ──────────────────────────────────── */
  var hd = $('#hd');
  var tick = false;

  function onScroll() {
    hd.classList.toggle('on', window.pageYOffset > 8);
    tick = false;
  }
  window.addEventListener('scroll', function () {
    if (!tick) { window.requestAnimationFrame(onScroll); tick = true; }
  }, { passive: true });
  onScroll();

  /* ── 2. MENU MOBILE ────────────────────────────────── */
  var tg  = $('#hdToggle');
  var nav = $('#hdNav');

  function menu(open) {
    nav.classList.toggle('open', open);
    tg.setAttribute('aria-expanded', String(open));
    tg.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu');
    document.body.classList.toggle('lock', open);
  }

  tg.addEventListener('click', function () {
    menu(tg.getAttribute('aria-expanded') !== 'true');
  });
  $$('#hdNav a').forEach(function (a) {
    a.addEventListener('click', function () { menu(false); });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && tg.getAttribute('aria-expanded') === 'true') { menu(false); tg.focus(); }
  });
  window.addEventListener('resize', function () {
    if (window.innerWidth > 900) menu(false);
  });

  /* ── 3. REVELAÇÃO NO SCROLL ────────────────────────── */
  /* marca os alvos por seletor para manter o HTML limpo */
  var groups = [
    ['.hero__l, .hero__r, .shot', 0],
    ['.strip__l', 0],
    ['.sec__hd', 0],
    ['.rule', 60],
    ['.spec__i', 45],
    ['.gal .dev', 45],
    ['.os__hd, .os__col', 70],
    ['.os__notes li', 60],
    ['.norms, .audit', 0],
    ['.steps li', 60],
    ['.qts figure', 80],
    ['.plans, .bill', 0],
    ['.acc', 0],
    ['.cta__grid > *', 90]
  ];

  groups.forEach(function (g) {
    $$(g[0]).forEach(function (el, i) {
      if (el.hasAttribute('data-rv')) return;
      el.setAttribute('data-rv', '');
      if (g[1]) el.style.setProperty('--d', (i % 6) * g[1] + 'ms');
    });
  });

  /* elementos com animação interna (barras, gráficos, trilha, assinatura) */
  var inner = $$('.chart, .pnl__card, .card, .log, .spark, .sc-sign, .mbars');

  if (slow || !('IntersectionObserver' in window)) {
    $$('[data-rv]').concat(inner).forEach(function (el) { el.classList.add('vis'); });
  } else {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        e.target.classList.add('vis');
        io.unobserve(e.target);
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -50px 0px' });

    $$('[data-rv]').forEach(function (el) { io.observe(el); });
    inner.forEach(function (el) { io.observe(el); });
  }

  /* ── 4. CONTADORES ─────────────────────────────────── */
  function ease(t) { return 1 - Math.pow(1 - t, 3); }

  function count(el) {
    var to = parseFloat(el.getAttribute('data-count')) || 0;
    var t0 = null;
    function step(now) {
      if (t0 === null) t0 = now;
      var p = Math.min((now - t0) / 1400, 1);
      el.textContent = Math.round(to * ease(p));
      if (p < 1) window.requestAnimationFrame(step);
      else el.textContent = to;
    }
    window.requestAnimationFrame(step);
  }

  var nums = $$('[data-count]');
  if (slow || !('IntersectionObserver' in window)) {
    nums.forEach(function (el) { el.textContent = el.getAttribute('data-count'); });
  } else {
    var nio = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        count(e.target);
        nio.unobserve(e.target);
      });
    }, { threshold: 0.5 });
    nums.forEach(function (el) { nio.observe(el); });
  }

  /* ── 5. SCROLLSPY ──────────────────────────────────── */
  var links = $$('.hd__nav a[href^="#"]');
  var map = {};
  var secs = [];

  links.forEach(function (a) {
    var t = document.querySelector(a.getAttribute('href'));
    if (t) { map[t.id] = a; secs.push(t); }
  });

  if ('IntersectionObserver' in window && secs.length) {
    var sio = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        links.forEach(function (l) { l.classList.remove('act'); });
        if (map[e.target.id]) map[e.target.id].classList.add('act');
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    secs.forEach(function (s) { sio.observe(s); });
  }

  /* ── 6. ABAS ───────────────────────────────────────── */
  var tabs = $$('.tab');

  function pick(tab) {
    tabs.forEach(function (t) {
      var hit = t === tab;
      t.classList.toggle('on', hit);
      t.setAttribute('aria-selected', String(hit));
      var p = document.getElementById(t.getAttribute('aria-controls'));
      if (!p) return;
      p.hidden = !hit;
      p.classList.toggle('on', hit);
      if (hit) {
        /* dispara as animações internas do painel recém-aberto */
        $$('.chart, .card, .mbars, .spark', p).forEach(function (el) { el.classList.add('vis'); });
      }
    });
  }

  tabs.forEach(function (tab, i) {
    tab.addEventListener('click', function () { pick(tab); });
    tab.addEventListener('keydown', function (e) {
      var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      var n = tabs[(i + d + tabs.length) % tabs.length];
      n.focus(); pick(n);
    });
  });

  /* ── 7. ACORDEÃO ───────────────────────────────────── */
  $$('.acc__q').forEach(function (q) {
    var item = q.parentElement;
    var ans  = q.nextElementSibling;

    q.addEventListener('click', function () {
      var open = q.getAttribute('aria-expanded') === 'true';

      $$('.acc__i').forEach(function (o) {
        if (o === item) return;
        o.classList.remove('on');
        var oq = $('.acc__q', o), oa = $('.acc__a', o);
        if (oq) oq.setAttribute('aria-expanded', 'false');
        if (oa) oa.style.maxHeight = null;
      });

      q.setAttribute('aria-expanded', String(!open));
      item.classList.toggle('on', !open);
      ans.style.maxHeight = open ? null : ans.scrollHeight + 'px';
    });
  });

  /* ── 8. COBRANÇA MENSAL / ANUAL ────────────────────── */
  var bM = $('#bMes'), bA = $('#bAno');

  function billing(annual) {
    bM.classList.toggle('on', !annual);
    bA.classList.toggle('on', annual);

    $$('.plan__p b[data-m]').forEach(function (el) {
      el.classList.add('sw');
      window.setTimeout(function () {
        el.textContent = annual ? el.getAttribute('data-a') : el.getAttribute('data-m');
        el.classList.remove('sw');
      }, 160);
    });

    $$('[data-note]').forEach(function (n) {
      n.textContent = annual ? 'cobrado anualmente · equivale a 10 meses' : 'cobrado mensalmente';
    });
  }

  if (bM && bA) {
    bM.addEventListener('click', function () { billing(false); });
    bA.addEventListener('click', function () { billing(true); });
  }

  /* ── 9. RESFRIAMENTO (Live Activity / Dynamic Island) ─
     14 minutos exibidos, de 21°C até 4°C
     ─────────────────────────────────────────────────── */
  var TOTAL = 840, T0 = 21, T1 = 4, t = 0;

  var out = {
    time: [$('#hIsl'), $('#d1')],
    temp: [$('#hTmp'), $('#d2'), $('#d5')],
    bar:  [$('#hBar'), $('#d3'), $('#d6')],
    left: [$('#d4'), $('#d7')]
  };

  function clock(s) {
    var m = Math.floor(s / 60), r = Math.floor(s % 60);
    return m + ':' + (r < 10 ? '0' : '') + r;
  }

  function paint() {
    var left = Math.max(TOTAL - t, 0);
    var pct  = (t / TOTAL) * 100;
    var deg  = Math.round(T0 - (T0 - T1) * (t / TOTAL));
    var lbl  = clock(left);

    out.time.forEach(function (e) { if (e) e.textContent = lbl; });
    out.temp.forEach(function (e) { if (e) e.textContent = deg + '°C'; });
    out.bar .forEach(function (e) { if (e) e.style.width = pct + '%'; });
    out.left.forEach(function (e) { if (e) e.textContent = left > 0 ? lbl + ' restantes' : 'concluído'; });
  }

  paint();
  if (!slow) {
    window.setInterval(function () {
      t += 6;
      if (t > TOTAL + 30) t = 0;
      paint();
    }, 250);
  }

  /* ── 10. IMPRESSÃO EM LOTE (Live Update / Android) ──── */
  var LOT = 40, done = 0;
  var aBar = $('#aBar'), aCnt = $('#aCnt');

  function printing() {
    if (aBar) aBar.style.width = (done / LOT) * 100 + '%';
    if (aCnt) aCnt.textContent = done + ' de ' + LOT + ' etiquetas';
  }

  printing();
  if (!slow) {
    window.setInterval(function () {
      done += 1;
      if (done > LOT + 6) done = 0;
      if (done <= LOT) printing();
    }, 420);
  }

  /* ── 11. MÁSCARA DE TELEFONE ───────────────────────── */
  var fone = $('#f3');
  if (fone) {
    fone.addEventListener('input', function () {
      var v = fone.value.replace(/\D/g, '').slice(0, 11);
      var o = '';
      if (v.length > 0) o = '(' + v.slice(0, 2);
      if (v.length >= 3) o += ') ' + v.slice(2, v.length > 10 ? 7 : 6);
      if (v.length > 6)  o += '-' + v.slice(v.length > 10 ? 7 : 6);
      fone.value = o;
    });
  }

  /* ── 12. FORMULÁRIO ────────────────────────────────── */
  var form = $('#fm');

  if (form) {
    var rules = {
      f1: function (v) { return v.trim().length >= 3 ? '' : 'Informe o seu nome completo.'; },
      f2: function (v) { return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v.trim()) ? '' : 'Informe um e-mail válido.'; },
      f3: function (v) { return v.replace(/\D/g, '').length >= 10 ? '' : 'Informe o DDD e o número.'; }
    };

    function mark(input, msg) {
      var box  = input.closest('.fl');
      var slot = box ? box.querySelector('.er') : null;
      input.classList.toggle('bad', Boolean(msg));
      if (slot) slot.textContent = msg || '';
      return !msg;
    }

    Object.keys(rules).forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('blur', function () { mark(el, rules[id](el.value)); });
      el.addEventListener('input', function () {
        if (el.classList.contains('bad')) mark(el, rules[id](el.value));
      });
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var ok = true, first = null;

      Object.keys(rules).forEach(function (id) {
        var el = document.getElementById(id);
        if (!el) return;
        if (!mark(el, rules[id](el.value))) { ok = false; if (!first) first = el; }
      });

      var ck = $('#f7'), ckErr = $('.er--ck');
      if (ck && !ck.checked) {
        ok = false;
        if (ckErr) ckErr.textContent = 'É necessário autorizar o contato para prosseguir.';
        if (!first) first = ck;
      } else if (ckErr) {
        ckErr.textContent = '';
      }

      if (!ok) { if (first) first.focus(); return; }

      /* -----------------------------------------------------------
         INTEGRAÇÃO: troque o bloco abaixo pelo envio real.
           fetch('https://SEU-ENDPOINT/leads', {
             method: 'POST',
             headers: { 'Content-Type': 'application/json' },
             body: JSON.stringify(Object.fromEntries(new FormData(form)))
           }).then(function(){ $('#fmOk').hidden = false; });
         ----------------------------------------------------------- */
      var btn = form.querySelector('button[type="submit"]');
      if (btn) { btn.disabled = true; btn.textContent = 'Enviando...'; }

      window.setTimeout(function () {
        var ok2 = $('#fmOk');
        if (ok2) ok2.hidden = false;
      }, 600);
    });
  }

  /* ── 13. ROLAGEM SUAVE ─────────────────────────────── */
  $$('a[href^="#"]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      var id = a.getAttribute('href');
      if (!id || id === '#') return;
      var t2 = document.querySelector(id);
      if (!t2) return;
      e.preventDefault();
      var y = t2.getBoundingClientRect().top + window.pageYOffset - (hd.offsetHeight + 16);
      window.scrollTo({ top: y, behavior: slow ? 'auto' : 'smooth' });
      history.replaceState(null, '', id);
    });
  });

})();
