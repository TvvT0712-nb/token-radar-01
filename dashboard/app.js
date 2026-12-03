/* Token Radar radar-3: board, detail, ledger, model. Data is window.RADAR
   from data.js; farm steps mirror lib/model.ts farmSteps. */
(function () {
  'use strict';
  var R = window.RADAR;
  if (!R) { document.getElementById('rows').innerHTML = '<tr><td colspan="9">No radar data loaded.</td></tr>'; return; }

  /* Row shape: [rank, slug, name, catIdx, chainIdxs, tvl, age,
     expectedValue, launchImplied, odds, onWatchlist] */
  function row(a) {
    return { rank: a[0], slug: a[1], name: a[2], cat: R.cats[a[3]],
      chains: a[4].map(function (i) { return R.chains[i]; }), tvl: a[5],
      age: a[6], ev: a[7], launch: a[8], odds: a[9], wl: a[10] === 1 };
  }
  var rows = R.rows.map(row);
  var maxEv = rows.length ? rows[0].ev : 1;
  var bySlug = {};
  rows.forEach(function (r) { bySlug[r.slug] = r; });
  /* Ledger groups: [lane, catIdx, "slug,slug,..."] */
  var ledger = [];
  R.ledger.forEach(function (g) {
    g[2].split(',').forEach(function (slug) { ledger.push([slug, g[1], g[0]]); });
  });

  /* ---------- formatting ---------- */
  function money(n) {
    if (n >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function moneyFull(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  function ageText(a) {
    if (a === null || a === undefined) return '—';
    if (a >= 365) return (a / 365).toFixed(1) + 'y';
    return a + 'd';
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ---------- farm verdict (mirror of lib/model.ts farmVerdict) ---------- */
  function holdDays(age) {
    if (age === null || age === undefined) return 45;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function verdict(ev, age) {
    var weeks = Math.ceil(holdDays(age) / 7);
    var capture = Math.min(ev * 0.00002, 500);
    var gas = 3 + 2 * weeks + 2;
    var hours = Math.round((5 / 60 + weeks * (10 / 60) + 10 / 60) * 100) / 100;
    var net = capture - gas - hours * 25;
    return { capture: Math.round(capture), gas: gas, hours: hours,
      perHour: Math.round((net / hours) * 100) / 100, worth: net > 0 };
  }
  function verdictHtml(v) {
    var t = (v.perHour >= 0 ? '+$' : '-$') + Math.abs(v.perHour).toFixed(2) + '/hr';
    return '<span class="' + (v.worth ? 'good' : 'bad') + '">' + t + '</span>';
  }

  /* ---------- farm steps (mirror of lib/model.ts farmSteps) ---------- */
  function capitalFor(p) {
    if (p.tvl >= 1e9) return 250;
    if (p.tvl >= 1e8) return 150;
    if (p.tvl >= 25e6) return 100;
    return 50;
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
      return 'topping up the supply by a few dollars, repaying a little of the borrow, or voting on a proposal';
    if (c.indexOf('dex') >= 0 || c.indexOf('liquidity manager') >= 0 || c.indexOf('leveraged farm') >= 0)
      return 'rebalancing the range, collecting the fees, or routing one swap through the pool';
    if (c.indexOf('bridge') >= 0) return 'bridging a small amount back or across again';
    if (c.indexOf('stak') >= 0 || c.indexOf('restak') >= 0) return 'restaking the rewards or adding a little more stake';
    if (c.indexOf('derivative') >= 0 || c.indexOf('perpetual') >= 0 || c.indexOf('options') >= 0)
      return 'closing and reopening the hedge, or adjusting the margin by a few dollars';
    if (c.indexOf('risk curator') >= 0 || c.indexOf('capital allocator') >= 0 || c.indexOf('yield aggregator') >= 0)
      return 'depositing a few dollars more into the vault or moving between its vaults';
    return 'making a deposit, a swap, a borrow or a vote inside the app';
  }
  function exitFor(p) {
    var c = (p.cat || '').toLowerCase();
    if (c.indexOf('stak') >= 0 || c.indexOf('restak') >= 0) return 'unstake the stake and keep the receipt token in the wallet';
    if (c.indexOf('dex') >= 0 || c.indexOf('liquidity manager') >= 0 || c.indexOf('leveraged farm') >= 0)
      return 'remove the liquidity and keep the fees you earned';
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0)
      return 'repay the borrow, then withdraw the supply';
    if (c.indexOf('derivative') >= 0 || c.indexOf('perpetual') >= 0 || c.indexOf('options') >= 0)
      return 'close the position and withdraw the margin';
    return 'unwind the position in the reverse order you opened it';
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDays(p.age);
    var v = pick(p.slug);
    var gas = capital >= 150 ? 8 : 4;
    var vd = verdict(p.ev, p.age);
    var netText = vd.perHour >= 0 ? '+$' + vd.perHour.toFixed(2) : '-$' + Math.abs(vd.perHour).toFixed(2);
    var second = p.chains.length > 1 ? p.chains[1] : null;
    return [
      v === 0
        ? 'Set up a fresh wallet on ' + chain + ' for farming funds only, and write its seed phrase on paper kept offline. Cost: under $3 of gas. Time: 5 minutes.'
        : 'Open a separate wallet just for this farm on ' + chain + ', fund it with only what you are willing to put to work, and store the seed phrase offline. Cost: under $3 of gas. Time: 5 minutes.',
      actionFor(p, capital, chain) + ' Cost: $' + capital + ' of capital plus about $' + gas + ' of gas. Time: 15 minutes.',
      'Open ' + p.name + '\'s own docs or rewards page from the link it publishes itself and check whether it runs a points program; if it does, note what earns points and whether your position qualifies. Cost: free to check. Time: 10 minutes.',
      'Do one qualifying action each week, such as ' + weeklyFor(p) + '. Cost: about $2 of gas a week. Time: 10 minutes a week.',
      second !== null
        ? 'Repeat the core position on ' + second + ' with a smaller amount, so the farm shows activity on two chains. Cost: about $' + gas + ' of gas. Time: 15 minutes.'
        : 'Follow ' + p.name + '\'s own announcements channel and complete any quest or task it publishes for farmers. Cost: free. Time: 10 minutes a week.',
      'Keep the position open for at least ' + hold + ' days, so the activity shows up in more than one snapshot window. Cost: the $' + capital + ' stays in the position. Time: ' + hold + ' days.',
      'Halfway through the ' + hold + '-day hold, open ' + p.name + '\'s points page again and confirm your position still earns; if the rules changed, adjust the position rather than starting over. Cost: free to check. Time: 10 minutes.',
      'Plan the exit before you need it: ' + exitFor(p) + ', and keep a small position open in case the program rewards long holders. Cost: about $' + gas + ' of gas to unwind. Time: 15 minutes.',
      'Before you withdraw anything from ' + p.name + ', open the protocol\'s own points or rewards page from the link it publishes itself, and claim only there. Cost: free to check; never pay anyone to claim for you. Time: 10 minutes.',
      'Verdict: this farm\'s expected airdrop is about $' + vd.capture.toLocaleString('en-US') + ' against about $' + vd.gas + ' of gas and ' + vd.hours + ' hours of your time, which nets ' + netText + ' per hour — ' + (vd.worth ? 'worth the hours.' : 'not worth the hours, so skip it unless you farm it anyway.') + ' Keep a farm log with the wallet address, the dates and every transaction hash.'
    ];
  }
  window.RadarSteps = farmSteps;

  /* ---------- header, strip, top 10, stats ---------- */
  document.getElementById('asOf').textContent = R.as_of;
  document.getElementById('asOf2').textContent = R.as_of;
  var ig = R.integrity; // [total, ranked, live, set_aside]
  var exMap = {};
  R.excluded.forEach(function (e) { exMap[e[0]] = e[1]; });
  document.getElementById('strip').innerHTML =
    '<span><b>' + ig[0] + '</b> protocols accounted for: <b>' + ig[1] + '</b> ranked · <b>' +
    ig[2] + '</b> live-token · <b>' + ig[3] + '</b> set aside (' +
    (exMap.exchange || 0) + ' exchanges · ' + (exMap['wrapped, staked or bridged product'] || 0) +
    ' wrapped, staked or bridged · ' + (exMap['versioned pool of another protocol'] || 0) + ' versioned pools)</span>' +
    '<span class="ok">Blind miss ×' + R.fit.blind_miss.toFixed(2) + ' vs starter ×' + R.fit.starter_miss.toFixed(2) + '</span>';
  document.getElementById('top10').innerHTML = rows.slice(0, 10).map(function (r) {
    var vd = verdict(r.ev, r.age);
    return '<span class="chip" data-slug="' + esc(r.slug) + '">#' + r.rank + ' <b>' + esc(r.name) + '</b> ' +
      '<span class="ev">' + money(r.ev) + '</span> <span class="vd">' + (vd.perHour >= 0 ? '+' : '-') + '$' + Math.abs(vd.perHour).toFixed(0) + '/hr</span></span>';
  }).join('');
  document.querySelectorAll('.chip').forEach(function (el) {
    el.addEventListener('click', function () { select(el.getAttribute('data-slug'), true); });
  });
  var totalEv = rows.reduce(function (n, r) { return n + r.ev; }, 0);
  var sortedEv = rows.map(function (r) { return r.ev; }).sort(function (a, b) { return a - b; });
  var medianEv = sortedEv.length ? sortedEv[Math.floor(sortedEv.length / 2)] : 0;
  var worthN = rows.filter(function (r) { return verdict(r.ev, r.age).worth; }).length;
  var catCounts = {};
  rows.forEach(function (r) { catCounts[r.cat] = (catCounts[r.cat] || 0) + 1; });
  var topCat = Object.keys(catCounts).sort(function (a, b) { return catCounts[b] - catCounts[a]; })[0];
  function stat(v, label) { return '<div class="stat"><b>' + v + '</b><span>' + label + '</span></div>'; }
  document.getElementById('stats').innerHTML =
    stat(R.board, 'ranked') + stat(R.watchlist, 'on the watchlist') + stat(R.early, 'early finds') +
    stat(money(totalEv), 'total expected value') + stat(money(medianEv), 'median expected value') +
    stat(worthN + ' of ' + R.board, 'farms worth the hours') +
    stat(esc(topCat) + ' · ' + catCounts[topCat], 'biggest category');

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
  var worthEl = document.getElementById('worthOnly');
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
      if (worthEl.checked && !verdict(r.ev, r.age).worth) return false;
      return true;
    });
    var s = sortEl.value;
    list.sort(function (a, b) {
      if (s === 'implied') return b.launch - a.launch;
      if (s === 'odds') return b.odds - a.odds;
      if (s === 'verdict') return verdict(b.ev, b.age).perHour - verdict(a.ev, a.age).perHour;
      if (s === 'tvl') return b.tvl - a.tvl;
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
      var w = Math.max(2, Math.round((r.ev / maxEv) * 100));
      var vd = verdict(r.ev, r.age);
      html += '<tr data-slug="' + esc(r.slug) + '"' + (r.slug === selectedSlug ? ' class="sel"' : '') + '>' +
        '<td>' + r.rank + '</td>' +
        '<td><span class="name">' + esc(r.name) + '</span><br><span class="slug">' + esc(r.slug) + (r.wl ? ' · WATCHLIST' : '') + '</span></td>' +
        '<td>' + esc(r.cat) + '</td>' +
        '<td>' + esc(chains) + '</td>' +
        '<td class="num">' + money(r.tvl) + '</td>' +
        '<td class="num">' + money(r.launch) + '</td>' +
        '<td class="num"><span class="odds">' + r.odds.toFixed(2) + '</span></td>' +
        '<td class="num"><span class="val">' + money(r.ev) + '</span><div class="bar"><i style="width:' + w + '%"></i></div></td>' +
        '<td class="num">' + verdictHtml(vd) + '</td>' +
        '</tr>';
    });
    tbody.innerHTML = html || '<tr><td colspan="9">No protocols match the filters.</td></tr>';
  }

  tbody.addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-slug]');
    if (tr) select(tr.getAttribute('data-slug'), true);
  });

  /* ---------- detail ---------- */
  var detailEl = document.getElementById('detail');
  function cell(l, v) { return '<div class="cell"><span>' + l + '</span><b>' + v + '</b></div>'; }
  function select(slug, scroll) {
    var r = bySlug[slug];
    selectedSlug = slug;
    if (!r) { detailEl.hidden = true; renderBoard(); return; }
    var vd = verdict(r.ev, r.age);
    var steps = farmSteps(r).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    detailEl.innerHTML =
      '<button class="close" id="closeDetail">Close ✕</button>' +
      '<h2>#' + r.rank + ' ' + esc(r.name) + '<span class="slug">' + esc(r.slug) + '</span></h2>' +
      '<div class="badges"><span class="badge">Records no token</span>' +
      (r.wl ? '<span class="badge amber">Watchlist</span>' : '<span class="badge">Early find</span>') +
      '<span class="badge">' + esc(r.cat) + '</span>' +
      '<span class="badge violet">Odds ' + r.odds.toFixed(2) + '</span></div>' +
      '<div class="grid">' +
      cell('Expected value', moneyFull(r.ev)) +
      cell('Implied launch value', moneyFull(r.launch)) +
      cell('Token odds', r.odds.toFixed(2)) +
      cell('TVL', moneyFull(r.tvl)) +
      cell('Listed age', ageText(r.age)) +
      cell('Chains', esc(r.chains.slice(0, 3).join(', ')) + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '')) +
      cell('Verdict', (vd.perHour >= 0 ? '+$' : '-$') + Math.abs(vd.perHour).toFixed(2) + '/hr') +
      '</div>' +
      '<div class="math">ln(market cap) = ' + R.fit.intercept + ' + ' + R.fit.slope + ' × ln(TVL) + category offset → implied ' + moneyFull(r.launch) + ' × odds ' + r.odds.toFixed(2) + ' = expected ' + moneyFull(r.ev) + '</div>' +
      '<p class="verdict-line">Verdict: expected airdrop about <b>$' + vd.capture.toLocaleString('en-US') + '</b> against about <b>$' + vd.gas + '</b> of gas and <b>' + vd.hours + ' hours</b> — ' + (vd.worth ? '<b>worth the hours.</b>' : '<b class="skip">not worth the hours.</b>') + '</p>' +
      '<h3>How to farm it — 10 steps</h3><ol class="steps">' + steps + '</ol>';
    detailEl.hidden = false;
    document.getElementById('closeDetail').addEventListener('click', function () {
      selectedSlug = null; detailEl.hidden = true; renderBoard();
    });
    renderBoard();
    if (scroll) detailEl.scrollIntoView({ block: 'start' });
  }

  /* ---------- ledger ---------- */
  var laneNames = ['Live-token', 'Exchange', 'Wrapped / staked / bridged', 'Versioned pool'];
  var lqEl = document.getElementById('lq');
  var laneEl = document.getElementById('lane');
  var lcountEl = document.getElementById('lcount');
  var ledgerBody = document.getElementById('ledgerRows');
  function renderLedger() {
    var q = lqEl.value.trim().toLowerCase();
    var lane = laneEl.value;
    var list = ledger.filter(function (e) {
      if (lane !== '' && String(e[2]) !== lane) return false;
      if (q && e[0].indexOf(q) < 0) return false;
      return true;
    });
    lcountEl.textContent = list.length + ' of 560';
    var html = '';
    list.forEach(function (e) {
      var b = bySlug[e[0]];
      var name = b ? esc(b.name) + '<br><span class="slug">' + esc(e[0]) + ' · ranked #' + b.rank + '</span>'
        : '<span class="name">' + esc(e[0]) + '</span>';
      html += '<tr><td>' + name + '</td><td>' + esc(R.cats[e[1]]) + '</td><td>' + laneNames[e[2]] + '</td></tr>';
    });
    ledgerBody.innerHTML = html || '<tr><td colspan="3">No protocols match the filters.</td></tr>';
  }
  lqEl.addEventListener('input', renderLedger);
  laneEl.addEventListener('change', renderLedger);

  /* ---------- model tab ---------- */
  document.getElementById('fitLine').textContent =
    R.fit.intercept + ' + ' + R.fit.slope + ' × ln(TVL) + category offset';
  document.getElementById('fitText').innerHTML =
    'Huber robust regression of ln(market cap) on ln(TVL) plus a shrunk category offset (k=10), fitted on the <b>' +
    R.fit.reporters + '</b> live-token protocols in launch-comparable businesses (exchanges, chains and bridge / wrapped / staked products are not launch candidates). Every candidate term was tested on two held-out halves and a walk-forward split, and kept only if it beat the base model on both held-out halves. The category offset survived; growth, age and chain count did not. Blind miss <b>×' +
    R.fit.blind_miss.toFixed(2) + '</b> against the starter\'s flat 0.25 × TVL at <b>×' + R.fit.starter_miss.toFixed(2) + '</b>.';
  function testTable() {
    var h = '<table><tr><th>Test</th><th>Fitted</th><th>Starter</th><th>+Growth</th><th>+Age</th><th>+Chains</th></tr>';
    R.fit.tests.forEach(function (t) {
      h += '<tr><td>' + esc(t.name) + '</td><td>×' + t.fitted.toFixed(2) + '</td><td>×' + t.starter.toFixed(2) +
        '</td><td>×' + t.growth.toFixed(2) + '</td><td>×' + t.age.toFixed(2) + '</td><td>×' + t.chains.toFixed(2) + '</td></tr>';
    });
    return h + '</table>';
  }
  document.getElementById('testText').innerHTML =
    'Median multiplicative miss on unseen protocols: ' + testTable();
  document.getElementById('dropText').innerHTML =
    'Growth (×' + R.fit.dropped[0].a.toFixed(2) + ' / ×' + R.fit.dropped[0].b.toFixed(2) + ' on the two halves), age (×' +
    R.fit.dropped[1].a.toFixed(2) + ' / ×' + R.fit.dropped[1].b.toFixed(2) + ') and chain count (×' +
    R.fit.dropped[2].a.toFixed(2) + ' / ×' + R.fit.dropped[2].b.toFixed(2) + ') each failed to beat the base model on both held-out halves, so the model drops them. The base model without the category offset scores ×' +
    R.fit.tests[0].base.toFixed(2) + ' on held-out A, against ×' + R.fit.tests[0].fitted.toFixed(2) + ' with the offset — the offset is what carries it.';
  document.getElementById('coverText').innerHTML =
    'The board ranks <b>' + R.board + '</b> rows: the whole 40-protocol watchlist plus every other rankable pre-token protocol in the snapshot, including the 20 launchable ones above the floor that the list leaves out. Ledger: all 758 accounted for.';

  /* ---------- tabs ---------- */
  var tabs = document.querySelectorAll('.tabs button');
  function showTab(name) {
    tabs.forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-tab') === name); });
    ['board', 'ledger', 'model'].forEach(function (t) {
      document.getElementById('view-' + t).hidden = t !== name;
    });
    if (name === 'ledger') renderLedger();
  }
  tabs.forEach(function (b) {
    b.addEventListener('click', function () { showTab(b.getAttribute('data-tab')); });
  });

  /* ---------- controls + URL state ---------- */
  [qEl, catSel, chainSel, sortEl, watchEl, worthEl].forEach(function (el) {
    el.addEventListener('input', renderBoard);
    el.addEventListener('change', renderBoard);
  });
  var params = new URLSearchParams(window.location.search);
  if (params.get('q')) qEl.value = params.get('q');
  if (params.get('cat')) catSel.value = params.get('cat');
  if (params.get('chain')) chainSel.value = params.get('chain');
  if (params.get('sort')) sortEl.value = params.get('sort');
  if (params.get('watchlist') === '1') watchEl.checked = true;
  if (params.get('worth') === '1') worthEl.checked = true;
  if (params.get('tab')) showTab(params.get('tab'));
  renderBoard();
  if (params.get('slug')) select(params.get('slug'), false);
})();
