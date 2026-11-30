/* Token Radar — board, detail, filters. No network: all data is window.RADAR
   from data.js, written by main.ts from the same board as board.json.
   The farm steps below rebuild, from the same record, the six steps the
   model writes into board.json, so the page and the board agree. */
(function () {
  'use strict';
  var R = window.RADAR;
  if (!R) { document.getElementById('rows').innerHTML = '<tr><td colspan="8">No radar data loaded.</td></tr>'; return; }

  /* Row shape: [rank, slug, name, catIdx, chainIdxs, tvl, chg, age,
     implied, catMult, growthMult, ageMult, breadthMult, onWatchlist] */
  function row(rank, slug, name, cat, chains, tvl, chg, age, implied, cm, gm, am, bm, wl) {
    return { rank: rank, slug: slug, name: name, cat: R.cats[cat], chains: chains.map(function (i) { return R.chains[i]; }),
      tvl: tvl, chg: chg, age: age, implied: implied, cm: cm, gm: gm, am: am, bm: bm, wl: wl === 1 };
  }
  var rows = R.rows.map(function (a) { return row.apply(null, a); });
  var live = R.live.map(function (a) {
    return { slug: a[0], name: a[1], cat: R.cats[a[2]], chains: a[3].map(function (i) { return R.chains[i]; }),
      tvl: a[4], mcap: a[5], chg: a[6] };
  });
  var maxImplied = rows.length ? rows[0].implied : 1;

  /* ---------- formatting ---------- */
  function money(n) {
    if (n >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function moneyFull(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  function pct(c) {
    if (c === null || c === undefined) return '<span class="muted">—</span>';
    var cls = c >= 0 ? 'up' : 'down';
    return '<span class="' + cls + '">' + (c >= 0 ? '+' : '') + c.toFixed(1) + '%</span>';
  }
  function ageText(a) {
    if (a === null || a === undefined) return '—';
    if (a >= 365) return (a / 365).toFixed(1) + 'y';
    return a + 'd';
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ---------- farm steps (mirror of lib/model.ts farmSteps) ---------- */
  function capitalFor(p) {
    if (p.tvl >= 1e9) return 250;
    if (p.tvl >= 1e8) return 150;
    if (p.tvl >= 25e6) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 45;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function pick(slug) {
    var h = 0;
    for (var i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0;
    return h % 2;
  }
  function chainOf(p) { return p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function actionFor(p, capital, chain) {
    var c = (p.cat || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0 || c.indexOf('uncollateralized') >= 0)
      return 'Lend $' + capital + ' of USDC into ' + name + ' on ' + chain + ', then borrow a small amount against it to show both sides of the book.';
    if (c.indexOf('dex') >= 0 || c.indexOf('liquidity manager') >= 0 || c.indexOf('leveraged farm') >= 0)
      return 'Add $' + capital + ' of liquidity to ' + name + '\'s deepest pool on ' + chain + ' and leave the position earning fees.';
    if (c.indexOf('bridge') >= 0)
      return 'Bridge $' + capital + ' of USDC into ' + chain + ' through ' + name + ', then put the bridged funds to work inside its app.';
    if (c.indexOf('stak') >= 0 || c.indexOf('restak') >= 0 || c.indexOf('anchor btc') >= 0 || c.indexOf('decentralized btc') >= 0)
      return 'Stake $' + capital + ' of the chain\'s staking asset through ' + name + ' on ' + chain + ' and keep the receipt token in the same wallet.';
    if (c.indexOf('derivative') >= 0 || c.indexOf('perpetual') >= 0 || c.indexOf('options') >= 0 || c.indexOf('basis trad') >= 0)
      return 'Post $' + capital + ' of USDC as margin on ' + name + ' and open one small hedged position on ' + chain + '.';
    if (c.indexOf('rwa') >= 0)
      return 'Mint $' + capital + ' of ' + name + '\'s yield-bearing asset on ' + chain + ' and hold it in the farming wallet.';
    if (c.indexOf('stable') >= 0)
      return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + ' and keep it parked there.';
    if (c.indexOf('risk curator') >= 0 || c.indexOf('capital allocator') >= 0 || c.indexOf('yield aggregator') >= 0 || c.indexOf('curator') >= 0)
      return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and hold the vault shares in the farming wallet.';
    if (c.indexOf('prediction') >= 0)
      return 'Fund ' + name + ' with $' + capital + ' on ' + chain + ' and take one small position in an active market.';
    if (c.indexOf('insurance') >= 0)
      return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy active in the farming wallet.';
    if (c.indexOf('privacy') >= 0)
      return 'Make a $' + capital + ' private deposit through ' + name + ' on ' + chain + ' and keep the note the app gives you.';
    if (c.indexOf('index') >= 0)
      return 'Deposit $' + capital + ' into ' + name + '\'s index vault on ' + chain + ' and hold the position.';
    if (c.indexOf('payment') >= 0 || c.indexOf('card') >= 0)
      return 'Route $' + capital + ' of spending through ' + name + ' on ' + chain + ' and keep the receipts in the farming wallet.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and leave the position open.';
  }
  function weeklyFor(p) {
    var c = (p.cat || '').toLowerCase();
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0)
      return 'top up the supply by a few dollars, repay a little of the borrow, or vote on a proposal';
    if (c.indexOf('dex') >= 0 || c.indexOf('liquidity manager') >= 0 || c.indexOf('leveraged farm') >= 0)
      return 'rebalance the range, collect the fees, or route one swap through the pool';
    if (c.indexOf('bridge') >= 0) return 'bridge a small amount back or across again';
    if (c.indexOf('stak') >= 0 || c.indexOf('restak') >= 0) return 'restake the rewards or add a little more stake';
    if (c.indexOf('derivative') >= 0 || c.indexOf('perpetual') >= 0 || c.indexOf('options') >= 0)
      return 'close and reopen the hedge, or adjust the margin by a few dollars';
    if (c.indexOf('risk curator') >= 0 || c.indexOf('capital allocator') >= 0 || c.indexOf('yield aggregator') >= 0)
      return 'deposit a few dollars more into the vault or move between its vaults';
    return 'make a deposit, a swap, a borrow or a vote inside the app';
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age);
    var v = pick(p.slug);
    var gas = capital >= 150 ? 8 : 4;
    return [
      v === 0
        ? 'Set up a fresh wallet that holds only the funds you plan to farm with, and write its seed phrase on paper kept offline. Cost: under $3 of gas for the first transaction. Time: 5 minutes.'
        : 'Open a separate wallet just for this farm, fund it with only what you are willing to put to work, and store the seed phrase offline. Cost: under $3 of gas for the first transaction. Time: 5 minutes.',
      actionFor(p, capital, chain) + ' Cost: $' + capital + ' of capital plus about $' + gas + ' of gas. Time: 15 minutes to set up.',
      'Do one qualifying action each week, such as to ' + weeklyFor(p) + '. Cost: about $2 of gas a week. Time: 10 minutes a week.',
      'Keep the position open for at least ' + hold + ' days, so the activity shows up in more than one snapshot window. Cost: the $' + capital + ' stays in the position. Time: ' + hold + ' days.',
      'Before you withdraw anything, open the protocol\'s own points or rewards page from the link it publishes itself, and claim only there. Cost: free to check; never pay anyone to claim for you. Time: 10 minutes.',
      v === 0
        ? 'Keep a farm log with the wallet address, the dates and every transaction hash, so you can repeat the position or unwind it cleanly. Cost: nothing but the log. Time: 5 minutes.'
        : 'Write down the wallet, the dates and every transaction hash in a farm log, so the position can be repeated or unwound without guessing. Cost: nothing but the log. Time: 5 minutes.'
    ];
  }
  window.RadarSteps = farmSteps;

  /* ---------- header, stats, selects ---------- */
  document.getElementById('asOf').textContent = R.as_of;
  document.getElementById('asOf2').textContent = R.as_of;
  document.getElementById('globalMult').textContent = R.global_mult.toFixed(3);
  var totalImplied = rows.reduce(function (n, r) { return n + r.implied; }, 0);
  var sortedImplied = rows.map(function (r) { return r.implied; }).sort(function (a, b) { return a - b; });
  var medianImplied = sortedImplied.length ? sortedImplied[Math.floor(sortedImplied.length / 2)] : 0;
  var catCounts = {};
  rows.forEach(function (r) { catCounts[r.cat] = (catCounts[r.cat] || 0) + 1; });
  var topCat = Object.keys(catCounts).sort(function (a, b) { return catCounts[b] - catCounts[a]; })[0];
  document.getElementById('stats').innerHTML =
    stat(R.board, 'ranked') + stat(R.watchlist, 'on the watchlist') + stat(R.early, 'early finds') +
    stat(money(totalImplied), 'total implied value') + stat(money(medianImplied), 'median implied value') +
    stat(esc(topCat) + ' · ' + catCounts[topCat], 'biggest category') + stat(R.live_n, 'live tokens set aside');
  function stat(v, label) {
    return '<div class="stat"><b>' + v + '</b><span>' + label + '</span></div>';
  }

  var catSel = document.getElementById('cat');
  Object.keys(catCounts).sort().forEach(function (c) {
    var o = document.createElement('option');
    o.value = c; o.textContent = c + ' (' + catCounts[c] + ')';
    catSel.appendChild(o);
  });
  var chainCounts = {};
  rows.forEach(function (r) { r.chains.forEach(function (ch) { chainCounts[ch] = (chainCounts[ch] || 0) + 1; }); });
  var chainSel = document.getElementById('chain');
  Object.keys(chainCounts).sort(function (a, b) { return chainCounts[b] - chainCounts[a]; }).forEach(function (ch) {
    var o = document.createElement('option');
    o.value = ch; o.textContent = ch + ' (' + chainCounts[ch] + ')';
    chainSel.appendChild(o);
  });

  /* ---------- board ---------- */
  var qEl = document.getElementById('q');
  var sortEl = document.getElementById('sort');
  var watchEl = document.getElementById('watchOnly');
  var countEl = document.getElementById('count');
  var tbody = document.getElementById('rows');
  var selectedSlug = null;

  function filtered() {
    var q = qEl.value.trim().toLowerCase();
    var cat = catSel.value;
    var chain = chainSel.value;
    var list = rows.filter(function (r) {
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false;
      if (cat && r.cat !== cat) return false;
      if (chain && r.chains.indexOf(chain) < 0) return false;
      if (watchEl.checked && !r.wl) return false;
      return true;
    });
    var s = sortEl.value;
    list.sort(function (a, b) {
      if (s === 'tvl') return b.tvl - a.tvl;
      if (s === 'growth') return (b.chg === null ? -1e9 : b.chg) - (a.chg === null ? -1e9 : a.chg);
      if (s === 'age') return (b.age === null ? -1 : b.age) - (a.age === null ? -1 : a.age);
      if (s === 'name') return a.name < b.name ? -1 : 1;
      return a.rank - b.rank;
    });
    return list;
  }

  function renderBoard() {
    var list = filtered();
    countEl.textContent = list.length + ' of ' + rows.length + ' protocols';
    var html = '';
    list.forEach(function (r) {
      var chains = r.chains.slice(0, 2).join(', ') + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '');
      var w = Math.max(2, Math.round((r.implied / maxImplied) * 100));
      html += '<tr data-slug="' + esc(r.slug) + '"' + (r.slug === selectedSlug ? ' class="sel"' : '') + '>' +
        '<td>' + r.rank + '</td>' +
        '<td><span class="name">' + esc(r.name) + '</span><br><span class="slug">' + esc(r.slug) + (r.wl ? ' · WATCHLIST' : '') + '</span></td>' +
        '<td>' + esc(r.cat) + '</td>' +
        '<td>' + esc(chains) + '</td>' +
        '<td class="num">' + money(r.tvl) + '</td>' +
        '<td class="num">' + pct(r.chg) + '</td>' +
        '<td class="num">' + ageText(r.age) + '</td>' +
        '<td class="num"><span class="val">' + money(r.implied) + '</span><div class="bar"><i style="width:' + w + '%"></i></div></td>' +
        '</tr>';
    });
    tbody.innerHTML = html || '<tr><td colspan="8">No protocols match the filters.</td></tr>';
  }

  tbody.addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-slug]');
    if (tr) select(tr.getAttribute('data-slug'), true);
  });

  /* ---------- detail ---------- */
  var detailEl = document.getElementById('detail');
  function select(slug, scroll) {
    var r = rows.find(function (x) { return x.slug === slug; });
    selectedSlug = slug;
    if (!r) { detailEl.hidden = true; renderBoard(); return; }
    var base = r.tvl * r.cm;
    var steps = farmSteps(r).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    detailEl.innerHTML =
      '<button class="close" id="closeDetail">Close ✕</button>' +
      '<h2>#' + r.rank + ' ' + esc(r.name) + '<span class="slug">' + esc(r.slug) + '</span></h2>' +
      '<div class="badges"><span class="badge">Records no token</span>' +
      (r.wl ? '<span class="badge amber">Watchlist</span>' : '<span class="badge">Early find</span>') +
      '<span class="badge">' + esc(r.cat) + '</span></div>' +
      '<div class="grid">' +
      '<div class="cell"><span>Implied value</span><b>' + moneyFull(r.implied) + '</b></div>' +
      '<div class="cell"><span>TVL</span><b>' + moneyFull(r.tvl) + '</b></div>' +
      '<div class="cell"><span>7-day change</span><b>' + (r.chg === null ? '—' : (r.chg >= 0 ? '+' : '') + r.chg.toFixed(2) + '%') + '</b></div>' +
      '<div class="cell"><span>Listed age</span><b>' + ageText(r.age) + '</b></div>' +
      '<div class="cell"><span>Chains</span><b>' + esc(r.chains.join(', ')) + '</b></div>' +
      '</div>' +
      '<div class="math">' + moneyFull(r.tvl) + ' TVL × ' + r.cm.toFixed(3) + ' category multiple × ' + r.gm.toFixed(3) +
      ' growth × ' + r.am.toFixed(3) + ' age × ' + r.bm.toFixed(3) + ' breadth = ' + moneyFull(r.implied) +
      ' &nbsp;(base ' + moneyFull(base) + ')</div>' +
      '<h3>How to farm it — 6 steps</h3><ol class="steps">' + steps + '</ol>';
    detailEl.hidden = false;
    document.getElementById('closeDetail').addEventListener('click', function () {
      selectedSlug = null; detailEl.hidden = true; renderBoard();
    });
    renderBoard();
    if (scroll) detailEl.scrollIntoView({ block: 'start' });
  }

  /* ---------- live tab ---------- */
  var liveHtml = '';
  live.forEach(function (r) {
    var ratio = r.tvl > 0 && r.mcap ? (r.mcap / r.tvl).toFixed(2) + '×' : '—';
    liveHtml += '<tr><td><span class="name">' + esc(r.name) + '</span><br><span class="slug">' + esc(r.slug) + '</span></td>' +
      '<td>' + esc(r.cat) + '</td><td>' + esc(r.chains.slice(0, 3).join(', ')) + '</td>' +
      '<td class="num">' + money(r.tvl) + '</td><td class="num">' + (r.mcap ? money(r.mcap) : '—') + '</td>' +
      '<td class="num">' + ratio + '</td><td class="num">' + pct(r.chg) + '</td></tr>';
  });
  document.getElementById('liveRows').innerHTML = liveHtml;

  /* ---------- excluded tab ---------- */
  document.getElementById('excludedList').innerHTML = R.excluded.map(function (e) {
    return '<li><span>' + esc(e.reason) + '</span><b>' + e.count + '</b></li>';
  }).join('');

  /* ---------- tabs ---------- */
  var tabs = document.querySelectorAll('.tabs button');
  function showTab(name) {
    tabs.forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-tab') === name); });
    ['board', 'live', 'model', 'excluded'].forEach(function (t) {
      document.getElementById('view-' + t).hidden = t !== name;
    });
  }
  tabs.forEach(function (b) {
    b.addEventListener('click', function () { showTab(b.getAttribute('data-tab')); });
  });

  /* ---------- controls + URL state ---------- */
  [qEl, catSel, chainSel, sortEl, watchEl].forEach(function (el) {
    el.addEventListener('input', renderBoard);
    el.addEventListener('change', renderBoard);
  });
  var params = new URLSearchParams(window.location.search);
  if (params.get('q')) qEl.value = params.get('q');
  if (params.get('cat')) catSel.value = params.get('cat');
  if (params.get('chain')) chainSel.value = params.get('chain');
  if (params.get('sort')) sortEl.value = params.get('sort');
  if (params.get('watchlist') === '1') watchEl.checked = true;
  if (params.get('tab')) showTab(params.get('tab'));
  renderBoard();
  if (params.get('slug')) select(params.get('slug'), false);
})();
