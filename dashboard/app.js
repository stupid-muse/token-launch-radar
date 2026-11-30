// Token Launch Radar dashboard. Static and offline: it renders window.RadarData from the
// data.js file the entry program writes beside this folder. No network, no framework.
//
// THE MODEL THIS PAGE SHOWS (implemented in the entry's lib/model.ts):
// Every protocol that already has a token prices the market's exchange rate between market
// cap and TVL: ratio = mcap / tvl. Ratios are winsorised at the global median, so a token
// that does not exist yet is never priced richer than the middle of the tokens that do.
// A category's multiple is the 25th percentile of its tokenised peers' ratios (4+ peers),
// the geometric mean of the category median and the global 25th percentile (1-3 peers), or
// the global 25th percentile (no peers). Gross value = TVL x multiple. Launch odds (0.10 to
// 0.90) = 0.30 + 0.35 x maturity (tokenless days over 3 years) + 0.20 x growth (7-day TVL
// change, clamped and rescaled) + 0.15 x reach (chains, capped at 10). Implied value =
// gross x odds, and the board ranks on that discounted figure. The Live view lists the
// largest tokenised protocols with the market's own figures; they are evidence, not entries.
(function () {
  'use strict';

  var D = window.RadarData;
  var rows = D.rows;
  var bySlug = {};
  rows.forEach(function (r) { bySlug[r.slug] = r; });

  // ------------------------------------------------------------ formatting
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) {
    if (n === null || n === undefined) return '-';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function moneyFull(n) {
    return '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function pct(n) {
    if (n === null || n === undefined) return '<span class="flat">n/a</span>';
    var cls = n > 0 ? 'up' : n < 0 ? 'down' : 'flat';
    return '<span class="' + cls + '">' + (n > 0 ? '+' : '') + n.toFixed(1) + '%</span>';
  }
  function mult(n) { return n.toFixed(3) + 'x'; }

  // ------------------------------------------------------------ view state (in the hash, so a
  // view can be linked, screenshotted and returned to exactly)
  function readHash() {
    var s = { view: 'board', q: '', cat: '', set: 'all', sort: 'rank', slug: null };
    var h = location.hash.replace(/^#/, '');
    h.split('&').forEach(function (pair) {
      var kv = pair.split('=');
      if (kv.length !== 2) return;
      var k = kv[0], v = decodeURIComponent(kv[1]);
      if (k === 'p') { s.view = 'detail'; s.slug = v; }
      else if (k === 'view' && v === 'live') s.view = 'live';
      else if (k === 'q') s.q = v;
      else if (k === 'cat') s.cat = v;
      else if (k === 'set') s.set = v;
      else if (k === 'sort') s.sort = v;
    });
    return s;
  }
  function writeHash(s) {
    var parts = [];
    if (s.view === 'detail' && s.slug) parts.push('p=' + encodeURIComponent(s.slug));
    else if (s.view === 'live') parts.push('view=live');
    if (s.q) parts.push('q=' + encodeURIComponent(s.q));
    if (s.cat) parts.push('cat=' + encodeURIComponent(s.cat));
    if (s.set && s.set !== 'all') parts.push('set=' + s.set);
    if (s.sort && s.sort !== 'rank') parts.push('sort=' + s.sort);
    var next = '#' + parts.join('&');
    if (location.hash !== next) history.replaceState(null, '', next);
  }

  // ------------------------------------------------------------ board
  var SORTERS = {
    rank: function (a, b) { return a.rank - b.rank; },
    implied: function (a, b) { return b.implied_value_usd - a.implied_value_usd; },
    tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
    change: function (a, b) { return (b.change_7d || -1e9) - (a.change_7d || -1e9); },
    multiple: function (a, b) { return b.multiple - a.multiple; },
    odds: function (a, b) { return b.odds - a.odds; },
    name: function (a, b) { return a.name < b.name ? -1 : 1; }
  };

  function visibleRows(s) {
    var q = s.q.trim().toLowerCase();
    return rows.filter(function (r) {
      if (s.set === 'watch' && !r.watchlist) return false;
      if (s.set === 'early' && r.watchlist) return false;
      if (s.cat && (r.category || 'Uncategorised') !== s.cat) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) === -1) return false;
      return true;
    }).sort(SORTERS[s.sort] || SORTERS.rank);
  }

  function renderBoard(s) {
    var list = visibleRows(s);
    var html = list.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '">' +
        '<td class="num">' + r.rank + '</td>' +
        '<td><span class="name">' + esc(r.name) + '</span></td>' +
        '<td><span class="tag ' + (r.watchlist ? 'watch">Watchlist' : 'early">Early') + '</span></td>' +
        '<td>' + esc(r.category || 'Uncategorised') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td>' +
        '<td class="num">' + r.peer_count + '</td>' +
        '<td class="num">' + mult(r.multiple) + '</td>' +
        '<td class="num">' + r.odds.toFixed(2) + '</td>' +
        '<td class="num implied">' + moneyFull(r.implied_value_usd) + '</td></tr>';
    }).join('');
    document.getElementById('board-body').innerHTML = html || '<tr><td colspan="10">No protocol matches this filter.</td></tr>';
    document.getElementById('count').textContent =
      'Showing ' + list.length + ' of ' + rows.length + ' board rows. Click a row for its valuation breakdown and farm plan.';
    Array.prototype.forEach.call(document.querySelectorAll('#board-body tr[data-slug]'), function (tr) {
      tr.addEventListener('click', function () {
        location.hash = '#p=' + encodeURIComponent(tr.getAttribute('data-slug'));
      });
    });
  }

  // ------------------------------------------------------------ model panel
  function renderModel() {
    var c = D.constants, st = D.stats;
    var cats = D.category_multiples.map(function (m) {
      return '<tr><td>' + esc(m.category) + '</td><td class="num">' + m.peers + '</td>' +
        '<td class="num">' + mult(m.multiple) + '</td><td>' + esc(m.basis) + '</td></tr>';
    }).join('');
    document.getElementById('model-body').innerHTML =
      '<h3>Peer multiple</h3>' +
      '<p>Each of the ' + st.peer_count + ' tokenised protocols in the snapshot prices the market\'s own ' +
      'exchange rate between a token and the value it secures: <code>ratio = mcap / tvl</code>. Ratios are ' +
      'winsorised at their global median (' + mult(st.ratio_cap) + '): the frothy top half of the set, where a ' +
      'prediction market trades at 400x its TVL, cannot bend a category. A category\'s multiple is the ' +
      c.peer_quantile * 100 + 'th percentile of its peers\' ratios when it has at least ' + c.peer_min_full +
      ' peers; with 1 to 3 peers it is the geometric mean of the category median and the global ' +
      '25th percentile (' + mult(st.global_p25) + '); with none it is that global quartile.</p>' +
      '<h3>Launch odds</h3>' +
      '<p><code>odds = ' + c.odds_weights.base + ' + ' + c.odds_weights.maturity + ' x maturity + ' +
      c.odds_weights.growth + ' x growth + ' + c.odds_weights.reach + ' x reach</code>, clamped to ' +
      c.odds_min + '-' + c.odds_max + '. Maturity is days listed with no token over ' + c.maturity_days +
      ' days (no date scores ' + c.unknown_age_score + '); growth is the 7-day TVL change clamped to ' +
      c.growth_floor + '%..+' + c.growth_cap + '% and rescaled (unreported scores ' + c.unknown_growth_score +
      '); reach is the chain count capped at ' + c.reach_chains + '.</p>' +
      '<h3>Implied value</h3>' +
      '<p><code>gross = tvl x multiple</code>; <code>implied = gross x odds</code>. The board ranks on the ' +
      'implied, discounted figure, never on the gross. Nothing is priced from a list of names: change the ' +
      'snapshot and every multiple, odd and rank moves.</p>' +
      '<h3>Category multiples in this snapshot</h3>' +
      '<table><thead><tr><th>Category</th><th class="num">Peers</th><th class="num">Multiple</th><th>Basis</th></tr></thead>' +
      '<tbody>' + cats + '</tbody></table>';
  }

  // ------------------------------------------------------------ detail
  function bar(label, score, note) {
    return '<div class="bar-row"><label><span>' + label + '</span><span>' + score.toFixed(2) + ' - ' + note + '</span></label>' +
      '<div class="bar"><i style="width:' + Math.round(score * 100) + '%"></i></div></div>';
  }

  function renderDetail(s) {
    var r = bySlug[s.slug];
    var el = document.getElementById('view-detail');
    if (!r) { el.innerHTML = '<p>Unknown protocol. <a class="back" href="#">Back to the board</a></p>'; return; }
    var ageNote = r.age_days === null ? 'listing date not in the snapshot' : r.age_days + ' days tokenless';
    var growthNote = r.change_7d === null ? '7d change not reported' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '% TVL in 7d';
    el.innerHTML =
      '<a class="back" href="#">&larr; Back to the board</a>' +
      '<div class="detail-head"><h2>' + esc(r.name) + '</h2>' +
      '<span class="tag ' + (r.watchlist ? 'watch">Watchlist' : 'early">Early') + '</span>' +
      '<span class="slug">' + esc(r.slug) + '</span></div>' +
      '<p class="chains">' + esc(r.category || 'Uncategorised') + ' &middot; rank #' + r.rank + ' of ' + rows.length +
      ' &middot; chains: ' + esc(r.chains.join(', ') || 'none listed') + '</p>' +
      '<div class="grid">' +
      '<div class="card"><h3>Valuation breakdown</h3>' +
      '<p class="waterfall">TVL ' + moneyFull(r.tvl_usd) + ' <span class="op">x</span> ' + mult(r.multiple) +
      ' peer multiple <span class="op">=</span> ' + moneyFull(r.gross_usd) + ' gross<br>' +
      '<span class="op">x</span> ' + r.odds.toFixed(2) + ' launch odds <span class="op">=</span> ' +
      '<span class="result">' + moneyFull(r.implied_value_usd) + '</span> implied value</p>' +
      '<div class="stat"><span>Peer set</span><b>' + r.peer_count + ' tokenised in ' + esc(r.category || 'Uncategorised') + '</b></div>' +
      '<div class="stat"><span>Multiple basis</span><b>' + esc(r.peer_basis) + '</b></div>' +
      '<div class="stat"><span>Global quartile fallback</span><b>' + mult(D.stats.global_p25) + '</b></div></div>' +
      '<div class="card"><h3>Launch odds: ' + r.odds.toFixed(2) + '</h3>' +
      bar('Maturity', r.odds_parts.maturity, ageNote) +
      bar('Growth', r.odds_parts.growth, growthNote) +
      bar('Reach', r.odds_parts.reach, r.chains.length + (r.chains.length === 1 ? ' chain' : ' chains')) +
      '<div class="stat"><span>Listed</span><b>' + esc(r.listed_at || 'not in snapshot') + '</b></div>' +
      '<div class="stat"><span>TVL change, 7d</span><b>' + (r.change_7d === null ? 'n/a' : r.change_7d.toFixed(1) + '%') + '</b></div></div>' +
      '<div class="card"><h3>Farm plan</h3><ol class="plan">' +
      r.farm_steps.map(function (step) { return '<li>' + esc(step) + '</li>'; }).join('') +
      '</ol></div>' +
      '</div>';
  }

  // ------------------------------------------------------------ live view
  function renderLive() {
    document.getElementById('live-body').innerHTML = D.live.map(function (p) {
      return '<tr><td><span class="name">' + esc(p.name) + '</span></td><td>' + esc(p.symbol || '-') + '</td>' +
        '<td>' + esc(p.category || 'Uncategorised') + '</td>' +
        '<td class="num">' + money(p.tvl_usd) + '</td><td class="num">' + money(p.mcap_usd) + '</td>' +
        '<td class="num">' + mult(p.ratio) + '</td></tr>';
    }).join('');
  }

  // ------------------------------------------------------------ chrome and routing
  function renderChrome() {
    var st = D.stats;
    document.getElementById('subline').textContent =
      'Pre-token protocols, priced by their tokenised peers. Snapshot ' + D.as_of + ', ' + D.source + '.';
    document.getElementById('mast-stats').innerHTML =
      '<div><span>Board rows</span><b>' + st.board_size + '</b></div>' +
      '<div><span>Watchlist</span><b>' + st.watchlist_size + ' / ' + st.watchlist_size + '</b></div>' +
      '<div><span>Early rows</span><b>' + st.early_size + '</b></div>' +
      '<div><span>Peer tokens</span><b>' + st.peer_count + '</b></div>';
    document.getElementById('footline').textContent =
      'Model ' + D.model_version + '. Every figure derives from the sealed snapshot at run time; ' +
      'already-tokenised protocols appear only in the Live view, at the market\'s own values.';
    var cats = {};
    rows.forEach(function (r) { cats[r.category || 'Uncategorised'] = true; });
    document.getElementById('cat').innerHTML = '<option value="">All categories</option>' +
      Object.keys(cats).sort().map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');
  }

  function render() {
    var s = readHash();
    document.getElementById('view-board').hidden = s.view !== 'board';
    document.getElementById('view-live').hidden = s.view !== 'live';
    document.getElementById('view-detail').hidden = s.view !== 'detail';
    if (s.view === 'board') {
      document.getElementById('q').value = s.q;
      document.getElementById('cat').value = s.cat;
      document.getElementById('set').value = s.set;
      document.getElementById('sort').value = s.sort;
      renderBoard(s);
    } else if (s.view === 'live') renderLive();
    else renderDetail(s);
  }

  function bindControls() {
    function push() {
      var s = readHash();
      s.view = 'board'; s.slug = null;
      s.q = document.getElementById('q').value;
      s.cat = document.getElementById('cat').value;
      s.set = document.getElementById('set').value;
      s.sort = document.getElementById('sort').value;
      writeHash(s);
      render();
    }
    ['q', 'cat', 'set', 'sort'].forEach(function (id) {
      document.getElementById(id).addEventListener('input', push);
      document.getElementById(id).addEventListener('change', push);
    });
    document.getElementById('to-live').addEventListener('click', function () { location.hash = '#view=live'; });
    document.getElementById('to-board').addEventListener('click', function () { location.hash = '#'; });
  }

  renderChrome();
  renderModel();
  bindControls();
  render();
  window.addEventListener('hashchange', render);
})();
