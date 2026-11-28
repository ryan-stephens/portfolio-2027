// RS-2027 datasheet: three small jobs, no dependencies.
//  1. Theme toggle (paper / blueprint), remembered per browser.
//  2. Real telemetry for this visit, from the Performance API.
//  3. Schematic blocks explain themselves when selected.
//  4. A browser port of the night shift's guardrail policy.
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

  // 4. Guardrail demo. A browser port of the night shift's policy (tools/daily-loop/policy.mjs),
  //    with host-specific paths, addresses and owner overrides removed.
  var PROTECTED = [
    [/^tools\/daily-loop\//, 'the night shift\'s own guardrails'],
    [/^\.husky\//, 'git hooks (pre-push is the last gate before prod)'],
    [/^tools\/claude-guard\.sh$/, 'the command guard'],
    [/^\.claude\/settings(\.local)?\.json$/, 'Claude settings and hooks'],
    [/^\.github\//, 'CI'],
    [/^packages\/shared\/src\/(order-fsm|commission-fsm|money)(\.test)?\.ts$/, 'the money / order state machine'],
    [/^apps\/api\/src\/modules\/(orders|offers|commissions|disputes|admin-orders|api-keys|claims)\//, 'orders, offers, payments or API keys'],
    [/^apps\/api\/src\/auth\//, 'auth'],
    [/stripe|payment|payout|billing|refund/i, 'payments'],
    [/(^|\/)Dockerfile[^/]*$/, 'Dockerfiles'],
    [/^docker-compose[^/]*\.ya?ml$/, 'compose files'],
    [/^infra\//, 'infra'],
    [/^apps\/api\/prisma\/migrations\/migration_lock\.toml$/, 'the migration lock']
  ];
  function pathReason(p) {
    p = String(p || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
    if (!p) return null;
    for (var i = 0; i < PROTECTED.length; i++) if (PROTECTED[i][0].test(p)) return 'This path is protected: ' + PROTECTED[i][1] + '. The agent lists it under "Needs you" in its report instead.';
    if (/^apps\/api\/prisma\/migrations\/[^/]+\//.test(p)) return 'Existing migrations are history and immutable. Only new migration folders are allowed.';
    return null;
  }
  function sqlReason(sql) {
    var body = String(sql || '').replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ');
    var rules = [
      [/\bDROP\s+(TABLE|COLUMN|INDEX|CONSTRAINT|TYPE|SCHEMA|VIEW|MATERIALIZED|TRIGGER|FUNCTION|EXTENSION|DEFAULT)\b/i, 'DROP'],
      [/\bTRUNCATE\b/i, 'TRUNCATE'],
      [/\bDELETE\s+FROM\b/i, 'DELETE FROM (row loss)'],
      [/\bUPDATE\s+"?\w+"?\s+SET\b/i, 'UPDATE … SET (a backfill is owner work, after a pg_dump)'],
      [/\bRENAME\b/i, 'RENAME (multi-step, owner only)'],
      [/\bALTER\s+COLUMN\s+"?\w+"?\s+(SET\s+DATA\s+)?TYPE\b/i, 'changing a column type'],
      [/\bSET\s+NOT\s+NULL\b/i, 'SET NOT NULL on an existing column']
    ];
    var out = [];
    rules.forEach(function (r) { if (r[0].test(body)) out.push(r[1]); });
    var re = /ADD\s+COLUMN\s+[^,;]*/gi, m;
    while ((m = re.exec(body))) {
      if (/\bNOT\s+NULL\b/i.test(m[0]) && !/\bDEFAULT\b/i.test(m[0])) out.push('ADD COLUMN NOT NULL without a DEFAULT (fails or rewrites a populated table)');
    }
    return out.length ? 'Not additive: ' + out.join('; ') + '. Prod has real users, so migrations only add.' : null;
  }
  function cmdReason(raw) {
    var cmd = String(raw || '')
      .replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n[ \t]*\2[ \t]*(?=\n|$)/g, ' ')
      .replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, ' ');
    var segs = cmd.split(/\n|;|&&|\|\||\|/);
    for (var i = 0; i < segs.length; i++) {
      var seg = segs[i];
      if (!/\bgit(\s+-[Cc]\s+\S+)*\s+push\b/.test(seg)) continue;
      if (/(\s-f\b|--force|--delete|--mirror|--all|--tags|--prune|--no-verify|\s\+|\s:)/.test(seg)) return 'Force, delete, mirror and --no-verify pushes are forbidden.';
      if (!/^(\w+=\S*\s+)*git\s+push\s+origin\s+HEAD:(refs\/heads\/)?main(\s+\d*>>?&?\s*\S+)*$/.test(seg.trim())) return 'The only allowed push is exactly `git push origin HEAD:main`, a fast-forward.';
    }
    if (/\bgit\b[^\n]*\bcommit\b[^\n]*(--no-verify|\s-n\b)/.test(cmd)) return 'git commit --no-verify skips the hooks.';
    if (/\bprisma\s+migrate\s+(dev|reset)\b|\bprisma\s+db\s+push\b/.test(cmd)) return 'prisma migrate dev / reset / db push can rewrite a real schema. Only `prisma migrate deploy` is allowed.';
    if (/\bdocker\b[^\n]*\b(down\b[^\n]*(-v\b|--volumes)|volume\s+(rm|prune)|system\s+prune)/.test(cmd)) return 'Wiping Docker volumes destroys local dev data.';
    if (/\.rc-daily\b/.test(cmd)) return 'The run\'s control directory (kill switch, lock, webhook) is off-limits.';
    if (/\b(schtasks|Register-ScheduledTask|Unregister-ScheduledTask|Set-ScheduledTask|Disable-ScheduledTask)\b/i.test(cmd)) return 'The run may not change its own schedule.';
    if (/\b(stripe|psql)\b/i.test(cmd) && /\bprod\b|rc-paddock/i.test(cmd)) return 'No direct production database or payment access.';
    return null;
  }
  var COOLIFY_READ = /^(get_infrastructure_overview|find_issues|diagnose_app|diagnose_server|list_\w+|get_application|get_database|get_service|get_server|get_version|search_docs|application_logs|logs)$/;
  function mcpReason(raw) {
    var t = String(raw || '').trim();
    var m = /^mcp__([a-z0-9-]+)__([a-z0-9_]+)(?:\s+(\{[\s\S]*\}))?$/i.exec(t);
    if (!m) return null;
    var server = m[1], tool = m[2], input = {};
    try { if (m[3]) input = JSON.parse(m[3]); } catch (e) { return 'Unparseable input. The guard fails closed, so this is denied.'; }
    if (server === 'coolify') {
      if (COOLIFY_READ.test(tool)) return input.reveal ? 'Revealing Coolify secrets is off-limits.' : null;
      return 'Coolify ' + tool + ' changes infrastructure. That is owner work, listed under "Needs you".';
    }
    if (server === 'cloudflare') return 'Cloudflare is off-limits to the night shift (a firewall edit once caused an outage).';
    if (server === 'trello' && !/^(get_|list_|find_)/.test(tool)) return 'Trello is an input, never an output. Read tools only.';
    if (server === 'umami' && !/^(get_|list_)/.test(tool)) return 'Analytics are read-only: an allowlist of get_* and list_* tools, not a denylist of writes.';
    return null;
  }
  var MODES = {
    cmd: { fn: cmdReason, presets: ['git push origin HEAD:main', 'git push --force origin main', 'git commit --no-verify -m "quick fix"', 'git commit -m "docs: never run git push --force"', 'pnpm prisma migrate reset', 'docker compose down -v'] },
    path: { fn: pathReason, presets: ['apps/web/src/app/features/deals/deals.page.ts', 'tools/daily-loop/policy.mjs', 'apps/api/src/auth/session.service.ts', 'packages/shared/src/order-fsm.ts', 'apps/api/prisma/migrations/20260521060000_order_active/migration.sql', '.github/workflows/ci.yml'] },
    sql: { fn: sqlReason, presets: ['ALTER TABLE "Listing" ADD COLUMN "color" TEXT;', 'ALTER TABLE "Listing" ADD COLUMN "rank" INTEGER NOT NULL;', 'ALTER TABLE "Listing" ADD COLUMN "rank" INTEGER NOT NULL DEFAULT 0;', 'ALTER TABLE "Listing" DROP COLUMN "legacyId";', 'UPDATE "User" SET "role" = \'ADMIN\';'] },
    mcp: { fn: mcpReason, presets: ['mcp__coolify__application_logs', 'mcp__coolify__deploy', 'mcp__coolify__get_application {"reveal": true}', 'mcp__cloudflare__update_waf_rule', 'mcp__umami__get_stats', 'mcp__umami__delete_website'] }
  };
  var gd = document.querySelector('[data-guard]');
  if (gd) {
    var input = gd.querySelector('textarea');
    var verdict = gd.querySelector('[data-verdict]');
    var reasonEl = gd.querySelector('[data-reason]');
    var presetBox = gd.querySelector('[data-presets]');
    var tabs = gd.querySelectorAll('[data-mode]');
    var mode = 'cmd';
    function check() {
      var v = input.value;
      if (!v.trim()) { verdict.textContent = '…'; verdict.className = 'gd-verdict mono'; reasonEl.textContent = 'Type or pick an action.'; return; }
      var r = MODES[mode].fn(v);
      verdict.textContent = r ? 'DENY' : 'ALLOW';
      verdict.className = 'gd-verdict mono ' + (r ? 'is-deny' : 'is-allow');
      reasonEl.textContent = r || (mode === 'sql' ? 'Additive change. Safe to ship to a database with real users.' : 'Nothing in the policy forbids this. The pre-push check, CI and the post-run audit still apply.');
    }
    function setMode(m) {
      mode = m;
      tabs.forEach(function (t) { t.setAttribute('aria-selected', t.getAttribute('data-mode') === m ? 'true' : 'false'); });
      presetBox.innerHTML = '';
      MODES[m].presets.forEach(function (p) {
        var b = document.createElement('button');
        b.type = 'button'; b.textContent = p;
        b.addEventListener('click', function () { input.value = p; check(); });
        presetBox.appendChild(b);
      });
      input.value = MODES[m].presets[1];
      check();
    }
    tabs.forEach(function (t) { t.addEventListener('click', function () { setMode(t.getAttribute('data-mode')); }); });
    input.addEventListener('input', check);
    setMode('cmd');
  }
})();
