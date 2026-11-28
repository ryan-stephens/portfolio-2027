// RS-2027 datasheet: three small jobs, no dependencies.
//  1. Theme toggle (paper / blueprint), remembered per browser.
//  2. Real telemetry for this visit, from the Performance API.
//  3. Schematic blocks explain themselves when selected.
(function () {
  'use strict';
  var root = document.documentElement;

  // 1. Theme
  try {
    var saved = localStorage.getItem('rs-theme');
    if (saved) root.setAttribute('data-theme', saved);
  } catch (e) {}
  var toggle = document.querySelector('[data-theme-toggle]');
  function current() {
    var t = root.getAttribute('data-theme');
    if (t) return t;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'blueprint' : 'paper';
  }
  function label() {
    if (toggle) toggle.setAttribute('aria-label', 'Switch to ' + (current() === 'paper' ? 'blueprint' : 'paper') + ' theme');
  }
  if (toggle) {
    label();
    toggle.addEventListener('click', function () {
      var next = current() === 'paper' ? 'blueprint' : 'paper';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('rs-theme', next); } catch (e) {}
      label();
    });
  }

  var y = document.querySelector('[data-year]');
  if (y) y.textContent = String(new Date().getFullYear());

  // 2. Telemetry. Every number here is measured in the visitor's browser.
  function fmtBytes(n) {
    if (n < 1024) return n + '<small>B</small>';
    return (n / 1024).toFixed(1) + '<small>KB</small>';
  }
  function fmtMs(n) { return Math.max(0, Math.round(n)) + '<small>ms</small>'; }
  function set(k, html) {
    var el = document.querySelector('[data-telemetry] [data-k="' + k + '"]');
    if (el) el.innerHTML = html;
  }
  function measure() {
    if (!window.performance || !performance.getEntriesByType) return;
    var nav = performance.getEntriesByType('navigation')[0];
    var res = performance.getEntriesByType('resource');
    var all = nav ? [nav].concat(res) : res;
    var bytes = 0, cached = true, js = 0, third = 0;
    all.forEach(function (e) {
      // transferSize is 0 on a cache hit; fall back to the encoded size so the number stays honest.
      var size = e.transferSize || e.encodedBodySize || 0;
      if (e.transferSize > 0) cached = false;
      bytes += size;
      try {
        if (new URL(e.name).host !== location.host) third++;
      } catch (x) {}
      if (/\.js(\?|$)/.test(e.name)) js += e.encodedBodySize || e.transferSize || 0;
    });
    if (nav) {
      set('ttfb', fmtMs(nav.responseStart - nav.requestStart));
      set('load', fmtMs((nav.loadEventEnd || performance.now()) - nav.startTime));
    }
    set('bytes', fmtBytes(bytes) + (cached ? ' <small>cached</small>' : ''));
    set('reqs', String(all.length));
    set('third', String(third));
    set('js', fmtBytes(js));
  }
  if (document.readyState === 'complete') setTimeout(measure, 0);
  else window.addEventListener('load', function () { setTimeout(measure, 0); });

  // 3. Schematic notes
  document.querySelectorAll('.fig-app').forEach(function (fig) {
    var note = fig.querySelector('.fig-note');
    var nodes = fig.querySelectorAll('.node');
    nodes.forEach(function (n) {
      n.setAttribute('role', 'button');
      function pick() {
        nodes.forEach(function (m) { m.classList.remove('is-on'); });
        n.classList.add('is-on');
        if (note) { note.textContent = n.getAttribute('data-note'); note.classList.add('has-note'); }
      }
      n.addEventListener('click', pick);
      n.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); }
      });
    });
  });
})();
