/* ═══════════════════════════════════════════════════════════════
   FX.JS — Capa de animaciones e interacción visual
   ───────────────────────────────────────────────────────────────
   Módulo 100 % visual y aislado. NO modifica datos, NO toca
   Firebase y NO cambia la lógica de script.js / app.js /
   search-dashboard.js. Solo observa el DOM que esos scripts ya
   actualizan y le añade animaciones.

   Se usa en index.html (visor) y en DATACE.html (dashboard);
   cada función se activa solo si encuentra sus elementos.
   ═══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var REDUCE = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $  = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var store = {
    get: function (k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } }
  };

  /* ─────────────────────────────────────────────────────────────
     1. ONDAS ANIMADAS EN CANVAS (splash + fondo del dashboard)
     ───────────────────────────────────────────────────────────── */
  function waves(canvas, opts) {
    if (!canvas || !canvas.getContext) return null;
    opts = opts || {};
    var ctx = canvas.getContext('2d');
    var lines = opts.lines || 14;
    var alpha = opts.alpha || 1;
    var speed = opts.speed || 1;
    var w = 0, h = 0, t = Math.random() * 10, running = true;

    function resize() {
      var dpr = Math.min(2, window.devicePixelRatio || 1);
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = Math.max(1, w * dpr); canvas.height = Math.max(1, h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function draw() {
      ctx.clearRect(0, 0, w, h);
      for (var i = 0; i < lines; i++) {
        var k = i / lines;
        var y0 = h * (0.22 + 0.62 * k);
        var amp = 16 + 36 * Math.abs(Math.sin(k * 3 + 1));
        ctx.beginPath();
        for (var x = 0; x <= w + 12; x += 12) {
          var y = y0
            + Math.sin(x * 0.0042 + t * (0.55 + k * 0.6) + i) * amp
            + Math.sin(x * 0.011 - t * 0.8 + k * 5) * amp * 0.35;
          if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        var a = (0.05 + 0.22 * (1 - Math.abs(k - 0.5) * 2)) * alpha;
        ctx.strokeStyle = 'hsla(' + (188 + k * 70) + ', 90%, 62%, ' + a + ')';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }

    function frame() {
      if (!running) return;
      draw();
      t += 0.008 * speed;
      window.requestAnimationFrame(frame);
    }

    resize();
    window.addEventListener('resize', resize);
    if (REDUCE) draw(); else frame();
    return { stop: function () { running = false; } };
  }

  /* ─────────────────────────────────────────────────────────────
     2. CONTADORES ANIMADOS
     Observa un elemento cuyo texto escribe otro script
     (ej. "128", "12.4 km", "45%", "1.234") y anima el cambio.
     fmt: 'int' (miles con punto, es-CO) | 'dec' (decimales con punto)
     ───────────────────────────────────────────────────────────── */
  function parseValue(text, fmt) {
    var m = String(text).trim().match(/^(-?[\d.,]*\d)(\s*)(.*)$/);
    if (!m) return null;
    var raw = m[1], v;
    if (fmt === 'dec') v = parseFloat(raw.replace(',', '.'));
    else v = parseFloat(raw.replace(/\./g, '').replace(',', '.'));
    if (!isFinite(v)) return null;
    var dec = 0;
    if (fmt === 'dec') { var d = raw.match(/[.,](\d+)$/); dec = d ? d[1].length : 0; }
    return { v: v, sep: m[2], suffix: m[3], dec: dec };
  }

  function formatValue(v, fmt, p) {
    var n = fmt === 'dec' ? v.toFixed(p.dec) : Math.round(v).toLocaleString('es-CO');
    return n + p.sep + p.suffix;
  }

  function countUp(el, fmt, onFrame) {
    if (!el) return;
    var last = null, cur = null, raf = 0;

    function run() {
      var txt = el.textContent;
      if (txt === last) return;            // cambio hecho por nosotros mismos
      var p = parseValue(txt, fmt);
      if (!p) { last = txt; cur = null; return; }
      var from = cur === null ? 0 : cur, to = p.v;
      window.cancelAnimationFrame(raf);
      if (REDUCE || from === to) {
        cur = to; last = txt; if (onFrame) onFrame(to); return;
      }
      var t0 = performance.now(), dur = 1000;
      last = formatValue(from, fmt, p);
      el.textContent = last;
      el.classList.remove('fx-bump'); void el.offsetWidth; el.classList.add('fx-bump');
      var step = function (now) {
        var k = Math.min(1, (now - t0) / dur);
        var e = 1 - Math.pow(1 - k, 3);
        var v = from + (to - from) * e;
        cur = v;
        last = k < 1 ? formatValue(v, fmt, p) : txt;
        el.textContent = last;
        if (onFrame) onFrame(v);
        if (k < 1) raf = window.requestAnimationFrame(step); else cur = to;
      };
      raf = window.requestAnimationFrame(step);
    }

    new MutationObserver(run).observe(el, { childList: true, characterData: true, subtree: true });
    run();
  }

  /* ─────────────────────────────────────────────────────────────
     3. BRILLO QUE SIGUE AL CURSOR (.fx-glow)
     ───────────────────────────────────────────────────────────── */
  function pointerGlow() {
    document.addEventListener('pointermove', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('.fx-glow') : null;
      if (!el) return;
      var r = el.getBoundingClientRect();
      el.style.setProperty('--mx', (e.clientX - r.left) + 'px');
      el.style.setProperty('--my', (e.clientY - r.top) + 'px');
    }, { passive: true });
  }

  /* ─────────────────────────────────────────────────────────────
     4. EFECTO RIPPLE EN BOTONES
     ───────────────────────────────────────────────────────────── */
  var RIPPLE_SEL = '.btn-add, .btn-primary, .btn-danger, .btn-dashboard, .layer-btn, .media-btn, .draw-btn, .btn-readonly, .btn-saber-mas, .fx-ripple-host';
  function ripples() {
    if (REDUCE) return;
    document.addEventListener('pointerdown', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest(RIPPLE_SEL) : null;
      if (!btn || btn.disabled) return;
      var r = btn.getBoundingClientRect();
      var size = Math.max(r.width, r.height);
      var s = document.createElement('span');
      s.className = 'fx-ripple';
      s.style.width = s.style.height = size + 'px';
      s.style.left = (e.clientX - r.left - size / 2) + 'px';
      s.style.top  = (e.clientY - r.top  - size / 2) + 'px';
      btn.appendChild(s);
      setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 650);
    });
  }

  /* ─────────────────────────────────────────────────────────────
     5. RE-ANIMAR CONTENEDORES SOLO CUANDO SU CONTENIDO CAMBIA
     (evita que todo "parpadee" si el script re-pinta igual)
     ───────────────────────────────────────────────────────────── */
  function animateOnChange(el) {
    if (!el) return;
    var sig = null;
    var check = function () {
      var now = el.textContent;
      if (now === sig) { el.classList.remove('fx-animate'); return; }
      sig = now;
      el.classList.remove('fx-animate'); void el.offsetWidth; el.classList.add('fx-animate');
    };
    new MutationObserver(check).observe(el, { childList: true });
    check();
  }

  /* ─────────────────────────────────────────────────────────────
     6. REVELADO AL HACER SCROLL (.reveal → .is-in)
     ───────────────────────────────────────────────────────────── */
  function reveal() {
    var els = $$('.reveal');
    if (!els.length) return;
    if (!('IntersectionObserver' in window) || REDUCE) { els.forEach(function (e) { e.classList.add('is-in'); }); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); }
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -40px 0px' });
    els.forEach(function (e) { io.observe(e); });
  }

  /* ═════════════════════════════════════════════════════════════
     VISOR (index.html)
     ═════════════════════════════════════════════════════════════ */
  function initVisor() {
    if (!$('#map')) return;

    /* — Splash de entrada — */
    var splash = $('#fx-splash');
    if (splash) {
      waves($('#fx-splash-canvas'), { lines: 18 });
      var t0 = performance.now(), finished = false;
      var msgs = [
        'Conectando con Firebase Realtime Database…',
        'Descargando la red de canales…',
        'Cargando Box Culverts…',
        'Renderizando cartografía de Cartagena…'
      ];
      var mi = 0, status = $('#fx-splash-status');
      var rot = setInterval(function () {
        if (!status) return;
        status.classList.add('is-swap');
        setTimeout(function () { mi = (mi + 1) % msgs.length; status.textContent = msgs[mi]; status.classList.remove('is-swap'); }, 250);
      }, 1100);

      var done = function () {
        if (finished) return; finished = true;
        var wait = Math.max(0, 1600 - (performance.now() - t0));
        setTimeout(function () {
          clearInterval(rot);
          if (status) status.textContent = 'Sistema listo';
          splash.classList.add('is-done');
          document.body.classList.remove('fx-booting');
          setTimeout(function () { if (splash.parentNode) splash.parentNode.removeChild(splash); }, 950);
        }, wait);
      };
      var stat = $('#stat-total');
      if (stat) {
        new MutationObserver(function () { if (stat.textContent.trim() !== '—') done(); })
          .observe(stat, { childList: true, characterData: true, subtree: true });
      }
      setTimeout(done, 12000); // respaldo si Firebase tarda demasiado
    }

    /* — Contadores del HUD — */
    countUp($('#stat-total'), 'int');
    countUp($('#stat-visible'), 'int');
    countUp($('#stat-lineas'), 'int');
    countUp($('#stat-km'), 'dec');

    /* — Reloj — */
    var clock = $('#fx-clock');
    if (clock) {
      var tick = function () { clock.textContent = new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' }); };
      tick(); setInterval(tick, 15000);
    }

    /* — Mapa oscuro / claro — */
    var styleBtn = $('#btn-mapstyle'), styleLbl = $('#btn-mapstyle-lbl');
    var applyStyle = function (dark) {
      document.body.classList.toggle('map-dark', dark);
      if (styleBtn) styleBtn.classList.toggle('active', dark);
      if (styleLbl) styleLbl.textContent = dark ? 'Oscuro' : 'Claro';
    };
    applyStyle(store.get('fx-map-style') !== 'light');
    if (styleBtn) styleBtn.addEventListener('click', function () {
      var dark = !document.body.classList.contains('map-dark');
      applyStyle(dark);
      store.set('fx-map-style', dark ? 'dark' : 'light');
    });

    /* — Pantalla completa — */
    var fsBtn = $('#btn-fullscreen');
    if (fsBtn) {
      if (!document.documentElement.requestFullscreen) fsBtn.style.display = 'none';
      fsBtn.addEventListener('click', function () {
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen().catch(function () {});
      });
      document.addEventListener('fullscreenchange', function () {
        fsBtn.classList.toggle('active', !!document.fullscreenElement);
        window.dispatchEvent(new Event('resize')); // Leaflet recalcula tamaño
      });
    }

    /* — Atajo "/" para buscar — */
    document.addEventListener('keydown', function (e) {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      var tag = (document.activeElement && document.activeElement.tagName) || '';
      if (/INPUT|TEXTAREA|SELECT/.test(tag) || (document.activeElement && document.activeElement.isContentEditable)) return;
      var input = $('#canal-search');
      if (input) { e.preventDefault(); input.focus(); input.select(); }
    });

    /* — Panel lateral: entrada escalonada y re-animación al cambiar de canal — */
    var panel = $('#panel');
    if (panel) {
      Array.prototype.forEach.call(panel.children, function (c, i) { c.style.setProperty('--i', i); });
      $$('.panel__field', panel).forEach(function (f, j) { f.style.setProperty('--j', j); });
      var flip = false, name = $('#p-name');
      if (name) {
        new MutationObserver(function () {
          flip = !flip;
          panel.classList.remove('fx-r1', 'fx-r2');
          panel.classList.add(flip ? 'fx-r1' : 'fx-r2');
          panel.scrollTop = 0;
        }).observe(name, { childList: true, characterData: true, subtree: true });
      }
    }
  }

  /* ═════════════════════════════════════════════════════════════
     DASHBOARD (DATACE.html)
     ═════════════════════════════════════════════════════════════ */
  function initDashboard() {
    if (!$('#statusPanel')) return;

    waves($('#fx-bg-canvas'), { lines: 10, alpha: 0.55, speed: 0.6 });

    countUp($('#cardTotal'), 'int');
    countUp($('#cardWorstPct'), 'int');
    countUp($('#cardBestPct'), 'int');
    countUp($('#metaCount'), 'int');

    // Anillo de completitud: app.js no fija --stamp-deg, aquí lo animamos según el %
    var stamp = $('#stampCircle');
    countUp($('#stampPct'), 'int', function (v) {
      if (stamp) stamp.style.setProperty('--stamp-deg', (Math.max(0, Math.min(100, v)) * 3.6) + 'deg');
    });

    ['#barList', '#byLocalidad', '#byEstado', '#tableBody', '#groupView'].forEach(function (s) { animateOnChange($(s)); });
    reveal();
  }

  /* ─── ARRANQUE ─── */
  function boot() {
    pointerGlow();
    ripples();
    initVisor();
    initDashboard();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.__fx = { waves: waves, countUp: countUp };
})();
