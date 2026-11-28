// PreToken Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and renders
// the KPI strip, the held-out validation story, the ranked board in its lanes, the already-priced
// reference table, and a per-protocol detail drawer with the verdict, the model's full breakdown,
// the launch base rate, the comparables and the farm plan. No network: every byte arrived in data.js.
(function () {
  'use strict';

  var D = window.RADAR;
  if (!D) return;
  var rows = D.rows;
  var priced = D.priced || [];
  var L = D.lanes;
  var V = D.validation;
  var bySlug = {};
  rows.forEach(function (r) { bySlug[r.slug] = r; });

  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function compact(n) {
    if (n === null || n === undefined) return '—';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + n;
  }
  function full(n) {
    if (n === null || n === undefined) return '—';
    return '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function pctHtml(n) {
    if (n === null || n === undefined) return '<span class="pct">—</span>';
    var cls = n > 0 ? 'pos' : n < 0 ? 'neg' : '';
    return '<span class="pct ' + cls + '">' + (n > 0 ? '+' : '') + n.toFixed(1) + '%</span>';
  }
  function factor(n) { return '×' + Number(n).toFixed(3).replace(/0+$/, '').replace(/\.$/, '.0'); }

  // ---- header meta + KPI strip (every value read from the data) -----------
  document.getElementById('meta').textContent =
    'Snapshot ' + D.as_of + ' · source: ' + D.source + ' · floor ' + compact(D.floor_usd);
  var kpis = [
    ['Protocols scanned', L.scanned],
    ['Pre-token ranked', L.ranked],
    ['Watchlist covered', L.watchlist + '/' + D.watchlist_size],
    ['Farmable', L.farmable],
    ['Already priced', L.priced],
    ['Global multiple', '×' + D.global_multiple.toFixed(2)],
    ['Model version', D.model_version]
  ];
  document.getElementById('kpis').innerHTML = kpis.map(function (k) {
    return '<div class="kpi"><span class="kpi-v">' + esc(k[1]) + '</span><span class="kpi-l">' + esc(k[0]) + '</span></div>';
  }).join('');

  // ---- integrity strip: the held-out validation story ----------------------
  var errFactor = Math.pow(10, V.test_median_log_error).toFixed(1);
  document.getElementById('integrity-body').innerHTML =
    'The model was fitted on <strong>' + V.train_n + ' trading protocols</strong> and scored on <strong>' +
    V.test_n + ' it never saw</strong> (a pool of ' + V.pool + '). On those unseen protocols its median error is ' +
    '<strong>×' + errFactor + '</strong> (median log error ' + V.test_median_log_error + ', MdAPE ' +
    V.test_mdape_pct + '%), and <strong>' + V.test_within_2x_pct + '%</strong> of its prices land within 2× of the real market cap. ' +
    'Factors kept: <strong>' + esc(V.kept_factors.join(', ') || 'none') + '</strong>. Factors dropped: <strong>' +
    esc(V.dropped_factors.join(', ') || 'none') + '</strong>. ' +
    'Each candidate factor had to beat the simpler model on unseen protocols or be dropped; category multiples, age and chain reach did not, so the shipped model is the simple one that measured best.';

  // ---- model panel: variant table + reference multiples --------------------
  document.getElementById('variants').innerHTML =
    '<table class="mini"><thead><tr><th>Variant</th><th class="num">Median log error</th><th class="num">MdAPE</th><th class="num">Within 2×</th><th></th></tr></thead><tbody>' +
    V.variants.map(function (v) {
      var adopted = v.median_log_error === V.test_median_log_error && v.mdape_pct === V.test_mdape_pct;
      return '<tr' + (adopted ? ' class="adopted"' : '') + '><td>' + esc(v.name) + '</td><td class="num">' +
        v.median_log_error + '</td><td class="num">' + v.mdape_pct + '%</td><td class="num">' + v.within_2x_pct +
        '%</td><td>' + (adopted ? '<span class="adopted-tag">shipped</span>' : '') + '</td></tr>';
    }).join('') + '</tbody></table>';

  var multEl = document.getElementById('multiples');
  if (D.multiples && D.multiples.length) {
    multEl.innerHTML = D.multiples.map(function (m) {
      return '<span class="mult' + (m.source === 'global' ? ' fallback' : '') + '">' + esc(m.category) +
        ' <b>×' + m.multiple + '</b> · n=' + m.sample + (m.source === 'global' ? ' · global' : '') + '</span>';
    }).join('');
  } else {
    multEl.innerHTML = '';
  }

  // ---- filters --------------------------------------------------------------
  var cats = [], chains = [], seenC = {}, seenCh = {};
  rows.concat(priced).forEach(function (r) {
    var c = r.category || '(uncategorised)';
    if (!seenC[c]) { seenC[c] = 1; cats.push(c); }
    (r.chains || []).forEach(function (ch) { if (!seenCh[ch]) { seenCh[ch] = 1; chains.push(ch); } });
  });
  cats.sort(); chains.sort();
  var catSel = document.getElementById('f-cat');
  cats.forEach(function (c) {
    var o = document.createElement('option'); o.value = c; o.textContent = c; catSel.appendChild(o);
  });
  var chainSel = document.getElementById('f-chain');
  chains.forEach(function (c) {
    var o = document.createElement('option'); o.value = c; o.textContent = c; chainSel.appendChild(o);
  });

  // ---- lane tabs --------------------------------------------------------------
  var LANES = [
    { id: 'all', label: 'All ranked', count: L.ranked },
    { id: 'watchlist', label: 'Watchlist', count: L.watchlist },
    { id: 'farmable', label: 'Farmable', count: L.farmable },
    { id: 'set-aside', label: 'Set aside', count: L.set_aside },
    { id: 'priced', label: 'Already priced', count: L.priced }
  ];
  var state = { q: '', cat: '', chain: '', tvl: 0, lane: 'all', sort: 'rank', dir: 1 };
  var lanesEl = document.getElementById('lanes');
  lanesEl.innerHTML = LANES.map(function (t) {
    return '<button class="lane-tab' + (t.id === state.lane ? ' on' : '') + '" data-lane="' + t.id + '">' +
      esc(t.label) + ' <span class="lane-n">' + t.count + '</span></button>';
  }).join('');
  lanesEl.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-lane]') : null;
    if (!b) return;
    state.lane = b.getAttribute('data-lane');
    Array.prototype.forEach.call(lanesEl.querySelectorAll('.lane-tab'), function (t) {
      t.classList.toggle('on', t.getAttribute('data-lane') === state.lane);
    });
    render();
  });

  function passes(r) {
    if (state.cat && (r.category || '(uncategorised)') !== state.cat) return false;
    if (state.chain && (r.chains || []).indexOf(state.chain) === -1) return false;
    if (state.tvl && r.tvl_usd < state.tvl) return false;
    var q = state.q.trim().toLowerCase();
    if (q && r.name.toLowerCase().indexOf(q) === -1 && r.slug.indexOf(q) === -1) return false;
    return true;
  }
  function value(r, key) {
    if (key === 'rank') return r.rank;
    if (key === 'name') return r.name.toLowerCase();
    if (key === 'category') return (r.category || '').toLowerCase();
    if (key === 'tvl') return r.tvl_usd;
    if (key === 'change') return r.change_7d === null ? -Infinity : r.change_7d;
    if (key === 'odds') return r.launch_odds_pct;
    return r.implied_value_usd;
  }
  function visible() {
    var out = rows.filter(function (r) {
      if (state.lane !== 'all' && r.lane !== state.lane) return false;
      return passes(r);
    });
    out.sort(function (a, b) {
      var va = value(a, state.sort), vb = value(b, state.sort);
      if (va < vb) return -state.dir;
      if (va > vb) return state.dir;
      return a.rank - b.rank;
    });
    return out;
  }

  function laneChip(lane) {
    if (lane === 'watchlist') return '<span class="chip lane-watchlist">watchlist</span>';
    if (lane === 'farmable') return '<span class="chip lane-farmable">farmable</span>';
    return '<span class="chip lane-aside">set aside</span>';
  }
  function verdictChip(call) {
    if (call === 'FARM') return '<span class="chip v-farm">FARM</span>';
    if (call === 'WATCH') return '<span class="chip v-watch">WATCH</span>';
    return '<span class="chip v-aside">SET ASIDE</span>';
  }

  var tbody = document.getElementById('rows');
  var pricedBody = document.getElementById('priced-rows');
  var boardTable = document.getElementById('board');
  var pricedTable = document.getElementById('priced-table');
  var pricedCaption = document.getElementById('priced-caption');
  var countEl = document.getElementById('count');

  function render() {
    var isPriced = state.lane === 'priced';
    boardTable.hidden = isPriced;
    pricedTable.hidden = !isPriced;
    pricedCaption.hidden = !isPriced;
    if (isPriced) {
      var list = priced.filter(passes);
      countEl.textContent = 'Showing ' + list.length + ' of ' + priced.length + ' priced';
      pricedBody.innerHTML = list.length === 0
        ? '<tr><td colspan="6" class="empty">No protocol matches these filters.</td></tr>'
        : list.map(function (p) {
            var ratio = p.mcap_usd !== null && p.tvl_usd > 0 ? '×' + (p.mcap_usd / p.tvl_usd).toFixed(3) : '—';
            return '<tr><td class="name">' + esc(p.name) + '<span class="slug">' + esc(p.slug) + '</span></td>' +
              '<td class="cat">' + esc(p.category || '—') + '</td>' +
              '<td class="money num">' + compact(p.tvl_usd) + '</td>' +
              '<td class="money num">' + compact(p.mcap_usd) + '</td>' +
              '<td class="mult num">' + ratio + '</td>' +
              '<td class="num">' + pctHtml(p.change_7d) + '</td></tr>';
          }).join('');
      return;
    }
    var list2 = visible();
    countEl.textContent = 'Showing ' + list2.length + ' of ' + rows.length;
    if (list2.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" class="empty">No protocol matches these filters.</td></tr>';
      return;
    }
    tbody.innerHTML = list2.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '">' +
        '<td class="rank num">' + r.rank + '</td>' +
        '<td class="name">' + esc(r.name) + (r.watchlist ? '<span class="wl-badge">WL</span>' : '') + laneChip(r.lane) +
        '<span class="slug">' + esc(r.slug) + '</span></td>' +
        '<td class="cat">' + esc(r.category || '—') + '</td>' +
        '<td class="money num">' + compact(r.tvl_usd) + '</td>' +
        '<td class="num">' + pctHtml(r.change_7d) + '</td>' +
        '<td class="num odds">' + r.launch_odds_pct + '%</td>' +
        '<td>' + verdictChip(r.verdict.call) + '</td>' +
        '<td class="implied num">' + compact(r.implied_value_usd) + '</td></tr>';
    }).join('');
  }

  // ---- detail drawer ----------------------------------------------------------
  var detail = document.getElementById('detail');
  function openDetail(slug) {
    var r = bySlug[slug];
    if (!r) return;
    var m = r.model;
    var v = r.verdict;
    var aside = v.call === 'SET ASIDE';
    var verdictHtml =
      '<div class="verdict v-' + (v.call === 'FARM' ? 'farm' : v.call === 'WATCH' ? 'watch' : 'aside') + '">' +
      '<div class="verdict-call">' + esc(v.call) + '</div>' +
      (aside
        ? '<p class="verdict-why big-why">' + esc(v.why) + '</p>'
        : '<dl class="kv">' +
          '<dt>Out of pocket (gas &amp; fees)</dt><dd>≈' + full(v.cost_usd) + '</dd>' +
          '<dt>Working capital</dt><dd>' + full(v.capital_usd) + '</dd>' +
          '<dt>Hold window</dt><dd>' + v.days + ' days</dd></dl>' +
          '<p class="verdict-why">' + esc(v.why) + '</p>') +
      '</div>';
    var basisPhrase = r.launch_basis === 'category-age'
      ? 'in ' + esc(r.category || 'this category') + ', at least this old'
      : r.launch_basis === 'category'
        ? 'in ' + esc(r.category || 'this category')
        : 'snapshot-wide';
    var comps = r.comparables.length === 0
      ? '<p class="prose">No trading protocol in this category records a market cap in the snapshot.</p>'
      : '<table class="mini"><thead><tr><th>Comparable</th><th class="num">Market cap</th><th class="num">TVL</th><th class="num">MCap/TVL</th></tr></thead><tbody>' +
        r.comparables.map(function (c) {
          return '<tr><td>' + esc(c.name) + '</td><td class="num">' + compact(c.mcap_usd) + '</td><td class="num">' +
            compact(c.tvl_usd) + '</td><td class="num">×' + c.ratio + '</td></tr>';
        }).join('') + '</tbody></table>';
    detail.innerHTML =
      '<button class="close" id="d-close">Close ✕</button>' +
      '<h2>' + esc(r.name) + (r.watchlist ? '<span class="wl-badge">WL</span>' : '') + laneChip(r.lane) + '</h2>' +
      '<p class="sub">' + esc(r.slug) + ' · rank #' + r.rank + ' of ' + D.board_size + ' · ' + esc(r.category || 'uncategorised') + '</p>' +
      verdictHtml +
      '<div class="big-label">Implied token value</div><div class="big">' + full(r.implied_value_usd) + '</div>' +
      '<dl class="kv">' +
      '<dt>Total value locked</dt><dd>' + full(r.tvl_usd) + '</dd>' +
      '<dt>TVL change, 7 days</dt><dd>' + (r.change_7d === null ? '—' : r.change_7d.toFixed(1) + '%') + '</dd>' +
      '<dt>Chains</dt><dd>' + esc(r.chains.join(', ') || '—') + '</dd>' +
      '<dt>Tracked since</dt><dd>' + esc(r.listed_at || '—') + '</dd>' +
      '<dt>Days with no token</dt><dd>' + (r.age_days === null ? '—' : r.age_days) + '</dd>' +
      '</dl>' +
      '<h3>Model breakdown</h3>' +
      '<dl class="kv">' +
      '<dt>Multiple used (global median of the snapshot\'s trading protocols)</dt><dd>×' + m.multiple + '</dd>' +
      '<dt>Base value (TVL × multiple)</dt><dd>' + full(m.base_value_usd) + '</dd>' +
      '<dt>Momentum (7d ' + (m.change_7d_used > 0 ? '+' : '') + m.change_7d_used + '% used)</dt><dd>' + factor(m.momentum_factor) + '</dd>' +
      '<dt>Age factor</dt><dd>' + factor(m.age_factor) + '</dd>' +
      '<dt>Chain factor (' + m.chain_count + ' chain' + (m.chain_count === 1 ? '' : 's') + ')</dt><dd>' + factor(m.chain_factor) + '</dd>' +
      '<dt>Implied value</dt><dd>' + full(r.implied_value_usd) + '</dd>' +
      '</dl>' +
      '<p class="prose small">The category, age and chain-reach adjustments were tested out-of-sample and dropped, so they stand at 1.00 and do not move this price; only the global multiple and the momentum factor are applied.</p>' +
      '<h3>Launch odds</h3>' +
      '<div class="odds-big">' + r.launch_odds_pct + '%</div>' +
      '<p class="prose">' + r.launch_tokenized + ' of ' + r.launch_peers + ' peers ' + basisPhrase + ' already record a token.</p>' +
      '<p class="prose small">A base rate read off the snapshot, not a prediction that a token will be issued.</p>' +
      '<h3>Priced like these trading protocols</h3>' + comps +
      '<h3>Farm plan</h3>' +
      '<ul class="farm">' + r.farm_steps.map(function (s) {
        return '<li><label><input type="checkbox"> <span>' + esc(s) + '</span></label></li>';
      }).join('') + '</ul>';
    detail.hidden = false;
    document.getElementById('d-close').addEventListener('click', function () {
      detail.hidden = true;
      if (location.hash.indexOf('#p/') === 0) history.pushState(null, '', '#board');
    });
    detail.scrollTop = 0;
  }

  // ---- events -------------------------------------------------------------------
  document.getElementById('q').addEventListener('input', function (e) { state.q = e.target.value; render(); });
  catSel.addEventListener('change', function (e) { state.cat = e.target.value; render(); });
  chainSel.addEventListener('change', function (e) { state.chain = e.target.value; render(); });
  document.getElementById('f-tvl').addEventListener('change', function (e) { state.tvl = Number(e.target.value); render(); });
  Array.prototype.forEach.call(document.querySelectorAll('#board th.sortable'), function (th) {
    th.addEventListener('click', function () {
      var key = th.getAttribute('data-sort');
      if (state.sort === key) state.dir = -state.dir;
      else { state.sort = key; state.dir = key === 'name' || key === 'category' ? 1 : -1; if (key === 'rank') state.dir = 1; }
      Array.prototype.forEach.call(document.querySelectorAll('#board th .arrow'), function (a) { a.remove(); });
      var arrow = document.createElement('span');
      arrow.className = 'arrow';
      arrow.textContent = state.dir === 1 ? ' ▲' : ' ▼';
      th.appendChild(arrow);
      render();
    });
  });
  tbody.addEventListener('click', function (e) {
    var tr = e.target.closest ? e.target.closest('tr[data-slug]') : null;
    if (tr) location.hash = 'p/' + tr.getAttribute('data-slug');
  });

  function route() {
    var h = location.hash || '';
    if (h.indexOf('#p/') === 0) openDetail(decodeURIComponent(h.slice(3)));
    else if (h.indexOf('#cat/') === 0) {
      detail.hidden = true;
      state.cat = decodeURIComponent(h.slice(5));
      catSel.value = state.cat;
      render();
      document.getElementById('board-panel').scrollIntoView();
    } else if (h === '#top-board') {
      document.getElementById('board-panel').scrollIntoView();
    }
  }
  window.addEventListener('hashchange', route);

  render();
  route();
})();
