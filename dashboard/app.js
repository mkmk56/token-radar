/* Token Radar frontend — static, reads window.RADAR_DATA from ../data.js. No network. */
(function () {
  'use strict';
  var D = window.RADAR_DATA || {};
  var rows = D.rows || [], live = D.live || [];
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var num = function (v) { return typeof v === 'number' && isFinite(v); };
  function money(v) {
    if (!num(v)) return '—';
    var a = Math.abs(v), s = v < 0 ? '-$' : '$';
    if (a >= 1e9) return s + (a / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return s + (a / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M';
    if (a >= 1e3) return s + (a / 1e3).toFixed(a >= 1e5 ? 0 : 1) + 'K';
    return s + a.toFixed(a < 10 && a % 1 ? 2 : 0);
  }
  function moneyFull(v) {
    if (!num(v)) return '—';
    return (v < 0 ? '-$' : '$') + Math.abs(Math.round(v)).toLocaleString('en-US');
  }
  function pct(v, digits) { return num(v) ? (v * 100).toFixed(digits == null ? 0 : digits) + '%' : '—'; }
  function fixed(v, d) { return num(v) ? v.toFixed(d) : '—'; }
  function change(v) {
    if (!num(v)) return '<span class="cat">—</span>';
    var cls = v > 0 ? 'pos' : v < 0 ? 'neg' : 'cat';
    return '<span class="' + cls + '">' + (v > 0 ? '+' : '') + v.toFixed(1) + '%</span>';
  }
  function pill(verdict) {
    var v = String(verdict || 'WAIT').toUpperCase();
    return '<span class="pill v-' + v.toLowerCase() + '">' + esc(v) + '</span>';
  }
  function nph(row) {
    var v = row.farm && row.farm.net_per_hour_usd;
    if (!num(v)) return '—';
    return '<span class="nph nph-' + String(row.verdict || 'wait').toLowerCase() + '">' +
      (v < 0 ? '-$' : '$') + Math.abs(v).toFixed(2) + '</span>';
  }
  function chains(r) { return (r.chains || []).join(' · '); }

  /* ---------- cover ---------- */
  var led = D.ledger || {}, val = D.validation || {}, route = D.weekly_route || {};
  var vo = val.odds || {}, vv = val.valuation || {};
  $('meta-version').textContent = D.model_version || 'radar-v4-evidence';
  $('meta-date').textContent = 'Snapshot: ' + (D.as_of || '—');
  $('meta-source').textContent = 'Source: ' + (D.source || '—');
  $('meta-floor').textContent = 'TVL floor: ' + money(D.floor_usd);

  $('led-total').textContent = num(led.total) ? led.total.toLocaleString('en-US') : '—';
  $('led-ranked').textContent = num(led.ranked) ? led.ranked : '—';
  $('led-live').textContent = num(led.token_live) ? led.token_live : '—';
  $('led-aside').textContent = num(led.set_aside) ? led.set_aside : '—';
  if (num(led.total) && led.total > 0) {
    var seg = function (n, cls) {
      return '<i class="' + cls + '" style="width:' + (100 * (n || 0) / led.total).toFixed(1) + '%"></i>';
    };
    $('led-bar').innerHTML = seg(led.ranked, 'seg-ranked') + seg(led.token_live, 'seg-live') + seg(led.set_aside, 'seg-aside');
  }
  $('led-rule').textContent = led.selection_rule || '';
  $('led-watch').textContent = 'Watchlist coverage: ' +
    (num(led.watchlist_covered) ? led.watchlist_covered : '—') + ' / ' +
    (num(led.watchlist_size) ? led.watchlist_size : '—') + ' tracked protocols on the board';

  $('val-auc').textContent = fixed(vo.auc, 3);
  $('val-brier').textContent = fixed(vo.brier, 3);
  $('val-mederr').textContent = fixed(vv.median_abs_log10_error, 3);
  $('val-within').textContent = pct(vv.within_2x);
  $('val-note').textContent =
    'Odds model scored on ' + (num(vo.universe) ? vo.universe : '—') + ' protocols (' +
    (num(vo.positives) ? vo.positives : '—') + ' with token, ' +
    (num(vo.negatives) ? vo.negatives : '—') + ' without), ' +
    (num(vo.folds) ? vo.folds : 5) + '-fold held-out. Valuation tested on ' +
    (num(vv.peers) ? vv.peers : '—') + ' live peers it never saw.';
  $('val-base').textContent = 'Naive baseline: median error ' + fixed(vv.baseline_median_abs_log10_error, 3) +
    ' · within 2× ' + pct(vv.baseline_within_2x) + ' — model beats it on both';

  $('route-net').textContent = num(route.expected_net_per_hour_usd)
    ? '$' + route.expected_net_per_hour_usd.toFixed(2) : '—';
  $('route-cap').textContent = moneyFull(route.capital_usd);
  $('route-legs').textContent = (route.legs || []).length;
  $('route-cost').textContent = moneyFull(route.total_cost_usd);
  $('route-hours').textContent = num(route.total_hours) ? route.total_hours.toFixed(1) + ' h' : '—';
  $('route-list').innerHTML = (route.legs || []).map(function (leg) {
    return '<li><span class="rl-name">' + esc(leg.rank) + '. ' + esc(leg.name) + '</span>' +
      '<span class="rl-meta">' + money(leg.capital_usd) + ' · ' +
      (num(leg.hours) ? leg.hours.toFixed(1) + 'h' : '—') + '</span></li>';
  }).join('');

  /* ---------- filters ---------- */
  var tab = 'board';
  function fillSelect(id, values) {
    var sel = $(id), seen = {};
    values.forEach(function (v) { if (v) seen[v] = 1; });
    Object.keys(seen).sort().forEach(function (v) {
      var o = document.createElement('option');
      o.value = v; o.textContent = v; sel.appendChild(o);
    });
  }
  fillSelect('f-category', rows.concat(live).map(function (r) { return r.category; }));
  var allChains = [];
  rows.concat(live).forEach(function (r) { (r.chains || []).forEach(function (c) { allChains.push(c); }); });
  fillSelect('f-chain', allChains);

  function matches(r) {
    var q = $('q').value.trim().toLowerCase();
    var cat = $('f-category').value, ch = $('f-chain').value, vd = $('f-verdict').value;
    if (cat !== 'all' && r.category !== cat) return false;
    if (ch !== 'all' && (r.chains || []).indexOf(ch) < 0) return false;
    if (tab === 'board' && vd !== 'all' && r.verdict !== vd) return false;
    if (!q) return true;
    var hay = (r.name + ' ' + r.slug + ' ' + r.category + ' ' + chains(r)).toLowerCase();
    return hay.indexOf(q) >= 0;
  }

  function renderBoard() {
    var shown = rows.filter(matches);
    $('board-body').innerHTML = shown.map(function (r) {
      var odds = num(r.launch_odds) ? Math.max(0, Math.min(1, r.launch_odds)) : 0;
      return '<tr class="row" data-slug="' + esc(r.slug) + '" tabindex="0">' +
        '<td class="num rank">' + esc(r.rank) + '</td>' +
        '<td><span class="pname">' + esc(r.name) + '</span>' +
        '<span class="psub">' + esc(r.slug) + (chains(r) ? ' · ' + esc(chains(r)) : '') + '</span></td>' +
        '<td class="cat">' + esc(r.category) + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + change(r.change_7d) + '</td>' +
        '<td class="num">' + pct(r.launch_odds) +
        '<span class="oddsbar"><i style="width:' + (odds * 100).toFixed(0) + '%"></i></span></td>' +
        '<td class="num">' + money(r.conditional_value_usd) + '</td>' +
        '<td class="num"><b>' + money(r.implied_value_usd) + '</b></td>' +
        '<td>' + pill(r.verdict) + '</td>' +
        '<td class="num">' + nph(r) + '</td></tr>';
    }).join('') || '<tr><td colspan="10" class="cat">No protocols match these filters.</td></tr>';
    return shown.length;
  }

  function renderLive() {
    var shown = live.filter(matches);
    $('live-body').innerHTML = shown.map(function (r) {
      return '<tr><td><span class="pname">' + esc(r.name) + '</span>' +
        '<span class="psub">' + esc(r.slug) + '</span></td>' +
        '<td class="cat">' + esc(r.category) + '</td>' +
        '<td class="cat">' + esc(chains(r)) + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + money(r.mcap_usd) + '</td>' +
        '<td class="num">' + change(r.change_7d) + '</td>' +
        '<td class="num">' + (num(r.mcap_tvl_ratio) ? r.mcap_tvl_ratio.toFixed(3) + '×' : '—') + '</td></tr>';
    }).join('') || '<tr><td colspan="7" class="cat">No live peers match these filters.</td></tr>';
    return shown.length;
  }

  function render() {
    var n = tab === 'live' ? renderLive() : tab === 'board' ? renderBoard() : 0;
    $('row-count').textContent = tab === 'model' ? 'model notes' :
      n + ' of ' + (tab === 'live' ? live.length : rows.length) + ' shown';
  }
  ['q', 'f-category', 'f-chain', 'f-verdict'].forEach(function (id) {
    $(id).addEventListener('input', render);
    $(id).addEventListener('change', render);
  });

  document.querySelectorAll('.tabs button').forEach(function (btn) {
    btn.addEventListener('click', function () {
      tab = btn.getAttribute('data-tab');
      document.querySelectorAll('.tabs button').forEach(function (b) {
        b.setAttribute('aria-selected', b === btn ? 'true' : 'false');
      });
      $('view-board').hidden = tab !== 'board';
      $('view-live').hidden = tab !== 'live';
      $('view-model').hidden = tab !== 'model';
      $('f-verdict').disabled = tab !== 'board';
      render();
    });
  });

  /* ---------- model tab dynamics ---------- */
  $('m-slope').textContent = num(vv.size_slope)
    ? 'fitted slope ' + vv.size_slope.toFixed(3) + ' (bigger TVL, lower mcap/TVL)' : 'negative size slope';
  $('m-val-odds').textContent = vo.note || '';
  $('m-val-valuation').textContent = vv.note || '';
  $('route-body').innerHTML = (route.legs || []).map(function (leg) {
    return '<tr><td class="num rank">' + esc(leg.rank) + '</td>' +
      '<td><span class="pname">' + esc(leg.name) + '</span>' +
      '<span class="psub">' + esc(leg.slug) + '</span></td>' +
      '<td class="num">' + moneyFull(leg.capital_usd) + '</td>' +
      '<td class="num">' + moneyFull(leg.cost_usd) + '</td>' +
      '<td class="num">' + (num(leg.hours) ? leg.hours.toFixed(1) : '—') + '</td>' +
      '<td>' + pill(leg.verdict) + '</td>' +
      '<td class="cat">' + esc(leg.action || '') + '</td></tr>';
  }).join('');
  $('aside-body').innerHTML = (led.set_aside_reasons || []).map(function (r) {
    return '<tr><td>' + esc(r.reason) + '</td><td class="num">' + esc(r.count) + '</td></tr>';
  }).join('');
  $('mult-body').innerHTML = (D.category_multiples || []).map(function (c) {
    return '<tr><td>' + esc(c.category) + '</td>' +
      '<td class="num">' + esc(c.live_count) + '</td>' +
      '<td class="num">' + (num(c.median_ratio) ? c.median_ratio.toFixed(3) + '×' : '—') + '</td>' +
      '<td class="num">' + (num(c.assigned_multiple) ? c.assigned_multiple.toFixed(3) + '×' : '—') + '</td></tr>';
  }).join('');

  /* ---------- detail drawer ---------- */
  var bySlug = {};
  rows.forEach(function (r) { bySlug[r.slug] = r; });
  function kv(label, value, cls) {
    return '<div' + (cls ? ' class="' + cls + '"' : '') + '><span>' + label + '</span><b>' + value + '</b></div>';
  }
  function openDetail(r) {
    var f = r.farm || {};
    $('d-category').textContent = '#' + r.rank + ' · ' + (r.category || '') +
      (chains(r) ? ' · ' + chains(r) : '');
    $('d-title').textContent = r.name || r.slug;
    $('d-slug').textContent = r.slug || '';
    var steps = (r.farm_steps || []).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    $('d-content').innerHTML =
      '<div class="d-verdict">' + pill(r.verdict) +
      '<span>expected farm return</span><span class="nph nph-' +
      String(r.verdict || 'wait').toLowerCase() + '">' +
      (num(f.net_per_hour_usd) ? '$' + f.net_per_hour_usd.toFixed(2) + '/hr' : '—') + '</span></div>' +

      '<section class="d-sec"><h3>Valuation build-up</h3><div class="kv">' +
      kv('TVL (snapshot)', moneyFull(r.tvl_usd)) +
      kv('7-day TVL change', num(r.change_7d) ? (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%' : '—') +
      kv('Protocol age', num(r.age_days) ? Math.round(r.age_days) + ' days' : '—') +
      kv('Size-curve multiple', num(r.size_multiple) ? r.size_multiple.toFixed(3) + '×' : '—') +
      kv('Category residual', num(r.category_residual) ? r.category_residual.toFixed(3) + '×' : '—') +
      kv('Conditional value — if a token launches', moneyFull(r.conditional_value_usd), 'total') +
      kv('Launch odds (similar protocols with a token)', pct(r.launch_odds, 1)) +
      kv('Implied value = conditional × odds (EV claim)', moneyFull(r.implied_value_usd), 'total') +
      '</div><p class="d-note">Odds describe how often similar protocols already have a token; ' +
      'they do not predict whether or when this one launches. Implied value is this work\'s ' +
      'expected-value claim for ranking, not a price forecast.</p></section>' +

      '<section class="d-sec"><h3>Farm cost sheet</h3><div class="kv">' +
      kv('Capital to deploy', moneyFull(f.capital_usd)) +
      kv('Gas &amp; fees', moneyFull(f.gas_usd)) +
      kv('Steps', num(f.steps_count) ? f.steps_count : '—') +
      kv('Your time', num(f.hours) ? f.hours.toFixed(1) + ' hours' : '—') +
      kv('Expected gross (EV share)', moneyFull(f.expected_gross_usd)) +
      kv('Expected net', moneyFull(f.net_usd), 'total') +
      kv('Net per hour', num(f.net_per_hour_usd) ? '$' + f.net_per_hour_usd.toFixed(2) : '—', 'total') +
      '</div></section>' +

      (steps ? '<section class="d-sec"><h3>Farm steps</h3><ol class="steps">' + steps + '</ol></section>' : '');

    $('drawer').hidden = false;
    $('scrim').hidden = false;
    $('d-close').focus();
  }
  function closeDetail() { $('drawer').hidden = true; $('scrim').hidden = true; }
  $('board-body').addEventListener('click', function (e) {
    var tr = e.target.closest('tr.row');
    if (tr && bySlug[tr.getAttribute('data-slug')]) openDetail(bySlug[tr.getAttribute('data-slug')]);
  });
  $('board-body').addEventListener('keydown', function (e) {
    if (e.key !== 'Enter') return;
    var tr = e.target.closest('tr.row');
    if (tr && bySlug[tr.getAttribute('data-slug')]) openDetail(bySlug[tr.getAttribute('data-slug')]);
  });
  $('d-close').addEventListener('click', closeDetail);
  $('scrim').addEventListener('click', closeDetail);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDetail(); });

  render();
})();
