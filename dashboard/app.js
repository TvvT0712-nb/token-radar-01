(function () {
'use strict';
var R = window.RADAR;
if (!R) { document.getElementById('rows').innerHTML = '<tr><td colspan="12">No radar data loaded.</td></tr>'; return; }
var CHAINS = R.chains.split('|');
function deriveName(s) { return s.split('-').map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(' '); }
function row(a) {
  return { rank: a[0], slug: a[1], name: a[2] || deriveName(a[1]), cat: R.cats[a[3]],
    chains: a[4].map(function (i) { return CHAINS[i]; }), tvl: a[5],
    age: a[6], ev: a[7], wl: a[8] === 1, rankLo: a[9], rankHi: a[10], chg: a[11] };
}
var rows = R.rows.map(row);
var bySlug = {};
rows.forEach(function (r) { bySlug[r.slug] = r; });
var SD = R.fit.residual_sd;
var T75 = R.fit.range_t75, T90 = R.fit.range_t90;
function launchOf(r) { return Math.max(1, Math.round(Math.exp(R.fit.intercept + R.fit.slope * Math.log(r.tvl) + R.fit.chains_coef * Math.log(Math.max(1, r.chains.length))))); }
function rangeOf(r, z) { return Math.max(1, Math.round(r.ev * Math.exp(z * SD))); }
var BANDS = [[0, 180], [180, 365], [365, 730], [730, 1095], [1095, 1e9]];
function bandOf(age) {
  for (var i = 0; i < BANDS.length; i++) if (age >= BANDS[i][0] && age < BANDS[i][1]) return i;
  return BANDS.length - 1;
}
var CAT_OFF = {};
R.odds.cat_offsets.forEach(function (o) { CAT_OFF[o[0]] = o[1]; });
function catOff(cat) {
  var i = R.cats.indexOf(cat);
  return i < 0 ? 0 : (CAT_OFF[i] || 0);
}
var FAM_OFF = {};
R.odds.fam_offsets.forEach(function (o) { FAM_OFF[o[0]] = o[1]; });
function famOff(slug) { return FAM_OFF[slug.split('-')[0]] || 0; }
function oddsOf(r) {
  var off = catOff(r.cat) + famOff(r.slug);
  var fMax = Math.min(0.99, Math.max(0.01, R.odds.profile[R.odds.profile.length - 1] + off));
  var f = r.age === null
    ? Math.min(0.99, Math.max(0.01, R.odds.global_share + off))
    : Math.min(0.99, Math.max(0.01, R.odds.profile[bandOf(r.age)] + off));
  if (fMax <= f) return 0.01;
  return Math.round(Math.min(0.99, Math.max(0.01, (fMax - f) / (1 - f))) * 10000) / 10000;
}
function money(n) {
  var u = ['T', 'B', 'M', 'K'], d = [1e12, 1e9, 1e6, 1e3];
  for (var i = 0; i < 4; i++) if (n >= d[i]) return '$' + (n / d[i]).toFixed(i < 2 ? 2 : 1) + u[i];
  return '$' + Math.round(n);
}
function moneyFull(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
function ageText(a) {
  if (a === null || a === undefined) return '—';
  if (a >= 365) return (a / 365).toFixed(1) + 'y';
  return a + 'd';
}
function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
var CAP = 10000, SHARE = 0.0002, WEEKS = 12, TBILL = 0.04, HOUR = 25, MOVEIN = 1;
var CHEAP = 'Arbitrum|Optimism|Base|Polygon|Ink|Plume|Plume Mainnet|Monad|Berachain|Blast|Linea|Scroll|Starknet|Avalanche|Tron|Sui|Aptos|Cosmos|Osmosis|Bittensor|Plasma|Flare|Canton|Hyperliquid L1|Binance|Mantle|Mode|Fraxtal|Gravity|Sei|Injective|Cronos|Fantom|Celo|Kava|Near|Stellar|Cardano|Tezos|Algorand|Hedera|Flow|Polkadot|Kusama|Moonbeam|Moonriver|Aurora|Harmony|Elrond|Waves|Zilliqa|Ontology|VeChain|Theta'.split('|');
function gasPerTx(chain) {
  if (chain === 'Ethereum') return 1.0;
  if (chain === 'Solana') return 0.01;
  if (CHEAP.indexOf(chain) >= 0) return 0.1;
  return 0.5;
}
function cheapestChain(chains) {
  var best = chains.length > 0 ? chains[0] : 'Ethereum';
  var bestGas = gasPerTx(best);
  chains.forEach(function (c) { var g = gasPerTx(c); if (g < bestGas) { best = c; bestGas = g; } });
  return best;
}
function depositFor(tvl) { return Math.min(CAP, Math.round(SHARE * tvl)); }
function farmHours(w, s) { return Math.round(((70 + (s ? 15 : 10) + 10 * w) / 60) * 100) / 100; }
function farmVerdict(ev, tvl, chains, p) {
  p = p || {};
  var dropShare = p.drop || 0.07, weeks = p.weeks || WEEKS, hourUsd = p.hour || HOUR;
  var deposit = depositFor(tvl);
  var gtx = Math.min.apply(null, chains.map(gasPerTx));
  var gas = Math.round((MOVEIN + (5 + weeks) * gtx) * 100) / 100;
  var hours = farmHours(weeks, chains.length > 1);
  var tbill = Math.round(deposit * TBILL * (weeks * 7 / 365) * 100) / 100;
  var drop = ev * dropShare * deposit / tvl;
  var net = drop - gas;
  var perHour = Math.round((net / hours) * 100) / 100;
  var verdict = net > tbill && perHour > hourUsd ? 'FARM' : net > 0 ? 'MARGINAL' : 'SKIP';
  return { deposit_usd: deposit, drop_usd: Math.round(drop * 100) / 100, gas_usd: gas, hours: hours, tbill_usd: tbill, net_usd: Math.round(net * 100) / 100, net_usd_per_hour: perHour, verdict: verdict, worth_it: verdict === 'FARM', gtx: gtx };
}
function verdictHtml(v) {
  var t = (v.net_usd_per_hour >= 0 ? '+$' : '-$') + Math.abs(v.net_usd_per_hour).toFixed(2) + '/hr';
  return '<span class="' + (v.net_usd_per_hour >= 0 ? 'netpos' : 'netneg') + '">' + t + '</span>';
}
function pick(slug) {
  var h = 0;
  for (var i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0;
  return h % 2;
}
function has(c) {
  for (var i = 1; i < arguments.length; i++) if (c.includes(arguments[i])) return true;
  return false;
}
function actionFor(p, capital, chain) {
  var c = (p.cat || '').toLowerCase();
  var name = p.name;
  if (has(c,'lend','cdp','collateral','uncollateralized'))
    return 'Lend $' + capital + ' of USDC into ' + name + ' on ' + chain + ', then borrow a small amount against it to show both sides of the book.';
  if (has(c,'dex','liquidity manager','leveraged farm'))
    return 'Add $' + capital + ' of liquidity to ' + name + '\'s deepest pool on ' + chain + ' and leave the position earning fees.';
  if (has(c,'bridge'))
    return 'Bridge $' + capital + ' of USDC into ' + chain + ' through ' + name + ', then put the bridged funds to work inside its app.';
  if (has(c,'stak','restak','anchor btc','decentralized btc'))
    return 'Stake $' + capital + ' of the chain\'s staking asset through ' + name + ' on ' + chain + ' and keep the receipt token in the same wallet.';
  if (has(c,'derivative','perpetual','options','basis trad'))
    return 'Post $' + capital + ' of USDC as margin on ' + name + ' and open one small hedged position on ' + chain + '.';
  if (has(c,'rwa'))
    return 'Mint $' + capital + ' of ' + name + '\'s yield-bearing asset on ' + chain + ' and hold it in the farming wallet.';
  if (has(c,'stable'))
    return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + ' and keep it parked there.';
  if (has(c,'risk curator','capital allocator','yield aggregator','curator'))
    return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and hold the vault shares in the farming wallet.';
  if (has(c,'prediction'))
    return 'Fund ' + name + ' with $' + capital + ' on ' + chain + ' and take one small position in an active market.';
  if (has(c,'insurance'))
    return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy active in the farming wallet.';
  if (has(c,'privacy'))
    return 'Make a $' + capital + ' private deposit through ' + name + ' on ' + chain + ' and keep the note the app gives you.';
  if (has(c,'index'))
    return 'Deposit $' + capital + ' into ' + name + '\'s index vault on ' + chain + ' and hold the position.';
  if (has(c,'payment','card'))
    return 'Route $' + capital + ' of spending through ' + name + ' on ' + chain + ' and keep the receipts in the farming wallet.';
  return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and leave the position open.';
}
function weeklyFor(p) {
  var c = (p.cat || '').toLowerCase();
  if (has(c,'lend','cdp','collateral'))
    return 'topping up the supply by a few dollars, repaying a little of the borrow, or voting on a proposal';
  if (has(c,'dex','liquidity manager','leveraged farm'))
    return 'rebalancing the range, collecting the fees, or routing one swap through the pool';
  if (has(c,'bridge')) return 'bridging a small amount back or across again';
  if (has(c,'stak','restak')) return 'restaking the rewards or adding a little more stake';
  if (has(c,'derivative','perpetual','options'))
    return 'closing and reopening the hedge, or adjusting the margin by a few dollars';
  if (has(c,'risk curator','capital allocator','yield aggregator'))
    return 'depositing a few dollars more into the vault or moving between its vaults';
  return 'making a deposit, a swap, a borrow or a vote inside the app';
}
function exitFor(p) {
  var c = (p.cat || '').toLowerCase();
  if (has(c,'stak','restak')) return 'unstake the stake and keep the receipt token in the wallet';
  if (has(c,'dex','liquidity manager','leveraged farm'))
    return 'remove the liquidity and keep the fees you earned';
  if (has(c,'lend','cdp','collateral'))
    return 'repay the borrow, then withdraw the supply';
  if (has(c,'derivative','perpetual','options'))
    return 'close the position and withdraw the margin';
  return 'unwind the position in the reverse order you opened it';
}
function farmSteps(p) {
  if (!p.name) p.name = deriveName(p.slug);
  var chain = cheapestChain(p.chains);
  var capital = depositFor(p.tvl);
  var gtx = gasPerTx(chain);
  var v = pick(p.slug);
  var verdict = farmVerdict(p.ev, p.tvl, p.chains);
  var netText = verdict.net_usd_per_hour >= 0 ? '+$' + verdict.net_usd_per_hour.toFixed(2) : '-$' + Math.abs(verdict.net_usd_per_hour).toFixed(2);
  var verdictWord = verdict.verdict === 'FARM'
    ? 'farm it — the net beats the T-bill and the $25 an hour'
    : verdict.verdict === 'MARGINAL'
      ? 'marginal — the net is positive but beats neither the T-bill nor the $25 an hour'
      : 'skip it — the drop does not cover the gas';
  var sortedChains = p.chains.slice().sort(function (a, b) { return gasPerTx(a) - gasPerTx(b); });
  var secondChain = sortedChains.length > 1 ? sortedChains[1] : null;
  var steps = [
    v === 0
      ? 'Set up a fresh wallet on ' + chain + ' for farming funds only, and write its seed phrase on paper kept offline. Cost: about $1 to move funds in, plus one transaction of about $' + gtx + '. Time: 10 minutes.'
      : 'Open a separate wallet just for this farm on ' + chain + ', fund it with only what you are willing to put to work, and store the seed phrase offline. Cost: about $1 to move funds in, plus one transaction of about $' + gtx + '. Time: 10 minutes.',
    actionFor(p, capital, chain) + ' Cost: $' + capital + ' of capital plus about $' + (2 * gtx).toFixed(2) + ' of gas. Time: 15 minutes.',
    'Open ' + p.name + '\'s own docs or rewards page from the link it publishes itself and check whether it runs a points program; if it does, note what earns points and whether your position qualifies. Cost: free to check. Time: 10 minutes.',
    'Do one qualifying action each week, such as ' + weeklyFor(p) + '. Cost: about $' + gtx + ' of gas a week. Time: 10 minutes a week.',
    secondChain !== null
      ? 'Repeat the core position on ' + secondChain + ' with a smaller amount, so the farm shows activity on two chains. Cost: about $' + (2 * gtx).toFixed(2) + ' of gas. Time: 15 minutes once.'
      : 'Follow ' + p.name + '\'s own announcements channel and complete any quest or task it publishes for farmers. Cost: free. Time: 10 minutes once.',
    'Keep the position open for at least 84 days, so the activity shows up in more than one snapshot window. Cost: the $' + capital + ' stays in the position. Time: 84 days.',
    'Halfway through the 84-day hold, open ' + p.name + '\'s points page again and confirm your position still earns; if the rules changed, adjust the position rather than starting over. Cost: free to check. Time: 10 minutes.',
    'Plan the exit before you need it: ' + exitFor(p) + ', and keep a small position open in case the program rewards long holders. Cost: about $' + gtx + ' of gas to unwind. Time: 15 minutes.',
    'Before you withdraw anything from ' + p.name + ', open the protocol\'s own points or rewards page from the link it publishes itself, and claim only there. Cost: free to check; never pay anyone to claim for you. Time: 10 minutes.',
    'Verdict: a $' + verdict.deposit_usd.toLocaleString('en-US') + ' deposit for 12 weeks buys a modelled drop of about $' + verdict.drop_usd.toLocaleString('en-US') + ' against about $' + verdict.gas_usd + ' of gas and ' + verdict.hours + ' hours of your time, which nets $' + verdict.net_usd.toLocaleString('en-US') + ' (' + netText + ' per hour) against $' + verdict.tbill_usd + ' from the same deposit in a 4% T-bill — ' + verdictWord + '. Keep a farm log with the wallet address, the dates and every transaction hash.'
  ];
  return steps.map(function (s) {
    var t = s.trim();
    if (t.length > 600) t = t.slice(0, 596) + '...';
    return t;
  });
}
window.RadarSteps = farmSteps;
var sb = { drop: 0.07, weeks: 12, hour: 25 };
function sbVerdict(r) { return farmVerdict(r.ev, r.tvl, r.chains, sb); }
function formulaText() {
  var c = R.fit.chains_coef;
  return 'ln cap = ' + R.fit.intercept.toFixed(2) + ' + ' + R.fit.slope.toFixed(2) + ' ln TVL ' + (c < 0 ? '− ' : '+ ') + Math.abs(c).toFixed(2) + ' ln chains';
}
document.getElementById('meta').textContent = 'Model radar-7 · ' + formulaText() + ' · ' + R.as_of + ' · ' + R.integrity[0] + ' protocols';
var ig = R.integrity;
var farmN = rows.filter(function (r) { return farmVerdict(r.ev, r.tvl, r.chains).verdict === 'FARM'; }).length;
var margN = rows.filter(function (r) { return farmVerdict(r.ev, r.tvl, r.chains).verdict === 'MARGINAL'; }).length;
var totalEv = rows.reduce(function (n, r) { return n + r.ev; }, 0);
function stat(v, label) { return '<div class="stat"><b>' + v + '</b><span>' + label + '</span></div>'; }
document.getElementById('stats').innerHTML =
  stat(R.board, 'ranked') + stat(R.watchlist, 'on the watchlist') + stat(R.early, 'early finds') +
  stat('×' + R.fit.blind_miss.toFixed(2), 'blind miss (starter ×' + R.fit.starter_miss.toFixed(2) + ')') +
  stat(farmN + ' FARM · ' + margN + ' marginal', 'farm verdicts') +
  stat(money(totalEv), 'total expected value');
document.getElementById('selfcheck').textContent =
  'Self-check: ' + ig[0] + ' = ' + ig[1] + ' ranked + ' + ig[2] + ' live-token + ' + ig[3] + ' set aside. ' +
  'Model radar-7, ' + R.fit.reporters + ' reporters; miss ×' + R.fit.blind_miss.toFixed(2) +
  ' (A ×' + R.fit.tests[0].fitted.toFixed(2) + ' / B ×' + R.fit.tests[1].fitted.toFixed(2) + ' / WF ×' + R.fit.tests[2].fitted.toFixed(2) +
  ' / LOO ×' + R.fit.loo.fitted.toFixed(2) + ') vs starter ×' + R.fit.starter_miss.toFixed(2) + '.';
var pct = function (n) { return (n / ig[0] * 100).toFixed(1) + '%'; };
document.getElementById('acctbar').innerHTML =
  '<div class="a" style="width:' + pct(ig[1]) + '"></div><div class="b" style="width:' + pct(ig[2]) + '"></div><div class="c" style="width:' + pct(ig[3]) + '"></div>';
document.getElementById('acctleg').textContent =
  'Ranked ' + ig[1] + ' · Live-token ' + ig[2] + ' · Set aside ' + ig[3] + ' (' +
  R.excluded.map(function (e) { return e[1] + ' ' + e[0]; }).join(' · ') + ')';
function x2(n) { return '×' + n.toFixed(2); }
function termRow(name, get) {
  var c = function (k) { var v = get(k); return v === null || v === undefined ? '—' : x2(v); };
  return '<tr><td>' + name + '</td><td class="good">' + c('fitted') + '</td><td>' + c('starter') + '</td><td>' + c('base') + '</td><td>' + c('chains') + '</td><td>' + c('category') + '</td><td>' + c('age') + '</td><td>' + c('growth') + '</td><td>' + c('control') + '</td></tr>';
}
var evHtml = '<div class="ev"><h3>Value model — held-out miss, per term</h3><table>' +
  '<tr><th>Test</th><th>Fit</th><th>Start</th><th>Base</th><th>+Chain</th><th>+Cat</th><th>+Age</th><th>+Grow</th><th>+Ctrl</th></tr>' +
  R.fit.tests.map(function (t, i) { return termRow(esc(t.name), function (k) { return k === 'control' ? [R.fit.control.a, R.fit.control.b, R.fit.control.walk][i] : t[k]; }); }).join('') +
  termRow('Leave-one-out', function (k) { return k === 'starter' ? null : k === 'control' ? R.fit.control.loo : R.fit.loo[k]; }) +
  termRow('Held-out median (10 halves)', function (k) { return k === 'fitted' ? R.fit.halves.fitted : k === 'base' ? R.fit.halves.base : null; }) +
  '</table><p class="note">Chain count kept — beats base on LOO and WF; category, growth, age dropped. Control is another row\'s growth: it loses on every test, and real growth is worse than the control on LOO, so growth is noise. Median across 10 random halves (seeds 1–10, both directions).</p></div>';
var od = R.odds;
var evOdds = '<div class="ev"><h3>Token odds — Brier score</h3><table>' +
  '<tr><th>Test</th><th>Profile</th><th>Base rate</th><th>Control</th></tr>' +
  '<tr><td>Leave-one-out</td><td class="good">' + od.brier.loo.toFixed(3) + '</td><td>' + od.brier.base_loo.toFixed(3) + '</td><td>' + od.brier.control.loo.toFixed(3) + '</td></tr>' +
  '<tr><td>Walk-forward</td><td class="good">' + od.brier.walk.toFixed(3) + '</td><td>' + od.brier.base_walk.toFixed(3) + '</td><td>' + od.brier.control.walk.toFixed(3) + '</td></tr>' +
  '</table><p class="note">Age profile + family offset + shrunk category offset; control is another row\'s category (it does not help).</p></div>';
var f75 = Math.exp(T75 * SD), f90 = Math.exp(T90 * SD);
var evRange = '<div class="ev"><h3>Ranges — held-out honesty</h3><table>' +
  '<tr><th>Printed range</th><th>Stated</th><th>Held out</th></tr>' +
  '<tr><td>P25–P75</td><td>50%</td><td class="good">' + Math.round(R.fit.range_cover.p25 * 100) + '%</td></tr>' +
  '<tr><td>P10–P90</td><td>80%</td><td class="good">' + Math.round(R.fit.range_cover.p90 * 100) + '%</td></tr>' +
  '</table><p class="note">Student-t, df ' + R.fit.range_df + ' (P75 ×' + f75.toFixed(2) + ', P90 ×' + f90.toFixed(2) + '); rank ranges: 200 refits.</p></div>';
document.getElementById('evidence').innerHTML = evHtml + evOdds + evRange;
var catCounts = Object.create(null);
rows.forEach(function (r) { catCounts[r.cat] = (catCounts[r.cat] || 0) + 1; });
var catSel = document.getElementById('cat');
Object.keys(catCounts).sort().forEach(function (c) {
  var o = document.createElement('option');
  o.value = c; o.textContent = c + ' (' + catCounts[c] + ')';
  catSel.appendChild(o);
});
var qEl = document.getElementById('q');
var sortEl = document.getElementById('sort');
var wlEl = document.getElementById('wl');
var farmEl = document.getElementById('farm');
var tbody = document.getElementById('rows');
var selectedSlug = null;
function filtered() {
  var q = qEl.value.trim().toLowerCase();
  var cat = catSel.value;
  var list = rows.filter(function (r) {
    if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false;
    if (cat && r.cat !== cat) return false;
    if (wlEl.checked && !r.wl) return false;
    if (farmEl.checked && sbVerdict(r).verdict !== 'FARM') return false;
    return true;
  });
  var s = sortEl.value;
  list.sort(function (a, b) {
    if (s === 'launch') return launchOf(b) - launchOf(a);
    if (s === 'odds') return oddsOf(b) - oddsOf(a);
    if (s === 'tvl') return b.tvl - a.tvl;
    if (s === 'net') return sbVerdict(b).net_usd_per_hour - sbVerdict(a).net_usd_per_hour;
    return a.rank - b.rank;
  });
  return list;
}
function chgText(v) {
  if (v === null || v === undefined) return '—';
  return (v >= 0 ? '+' : '') + v.toFixed(1) + '%';
}
function renderBoard() {
  var list = filtered();
  var html = '';
  list.forEach(function (r) {
    var v = sbVerdict(r);
    var netCls = v.net_usd >= 0 ? 'netpos' : 'netneg';
    html += '<tr data-slug="' + esc(r.slug) + '">' +
      '<td><span class="rk">#' + r.rank + '</span></td>' +
      '<td>' + r.rankLo + '–' + r.rankHi + '</td>' +
      '<td class="proto"><b>' + esc(r.name) + '</b>' + (r.wl ? '<span class="wl">WATCHLIST</span>' : '') +
      '<span class="sub">' + esc(r.slug) + ' · ' + esc(r.cat) + ' · ' + esc(r.chains.slice(0, 2).join(', ')) + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') + '</span></td>' +
      '<td class="num">' + money(r.tvl) + '</td>' +
      '<td class="num">' + chgText(r.chg) + '</td>' +
      '<td class="num">' + ageText(r.age) + '</td>' +
      '<td class="num"><span class="odd">' + oddsOf(r).toFixed(2) + '</span></td>' +
      '<td class="num">' + money(launchOf(r)) + '</td>' +
      '<td class="num"><b>' + money(r.ev) + '</b></td>' +
      '<td class="num">' + money(rangeOf(r, -T75)) + '–' + money(rangeOf(r, T75)) + '</td>' +
      '<td><span class="verdict ' + v.verdict + '">' + v.verdict + '</span> <span class="' + netCls + '">' + (v.net_usd >= 0 ? '+$' : '−$') + Math.abs(Math.round(v.net_usd)).toLocaleString('en-US') + '</span><br><span class="vsub">$' + Math.round(v.drop_usd).toLocaleString('en-US') + ' drop − $' + v.gas_usd + ' fees</span></td>' +
      '<td class="num">' + verdictHtml(v) + '</td>' +
      '</tr>';
  });
  tbody.innerHTML = html || '<tr><td colspan="12">No protocols match the filters.</td></tr>';
  document.getElementById('boardFoot').textContent =
    list.length + ' of ' + rows.length + ' protocols. Expected value is this radar\'s own claim: fitted launch value × token odds — not a prediction that a token will be issued, or when. A protocol is said to record no token — never that it has none.';
}
tbody.addEventListener('click', function (e) {
  var tr = e.target.closest('tr[data-slug]');
  if (tr) select(tr.getAttribute('data-slug'), true);
});
var detailEl = document.getElementById('detail');
function setSolo(on) {
  var b = document.body;
  if (b) b.classList[on ? 'add' : 'remove']('solo');
}
function select(slug, scroll) {
  var r = bySlug[slug];
  selectedSlug = slug;
  if (!r) { detailEl.hidden = true; setSolo(false); renderBoard(); return; }
  if (slug && !scroll) setSolo(true);
  var v = farmVerdict(r.ev, r.tvl, r.chains); 
  var launch = launchOf(r);
  var odds = oddsOf(r);
  var fam = famOff(r.slug);
  var p25 = rangeOf(r, -T75), p75 = rangeOf(r, T75);
  var p10 = rangeOf(r, -T90), p90 = rangeOf(r, T90);
  var mult = launch / r.tvl;
  var peers = R.peers.map(function (p) {
    return { slug: p[0], cat: R.cats[p[1]], tvl: p[2], mcap: p[3], chains: p[4] };
  });
  var same = peers.filter(function (p) { return p.cat === r.cat; });
  same.sort(function (a, b) { return Math.abs(Math.log(a.tvl / r.tvl)) - Math.abs(Math.log(b.tvl / r.tvl)); });
  var near = same.slice(0, 5);
  if (near.length < 5) {
    var rest = peers.filter(function (p) { return near.indexOf(p) < 0; });
    rest.sort(function (a, b) { return Math.abs(Math.log(a.tvl / r.tvl)) - Math.abs(Math.log(b.tvl / r.tvl)); });
    near = near.concat(rest.slice(0, 5 - near.length));
  }
  var peerRows = near.map(function (p) {
    var modelVal = Math.max(1, Math.exp(R.fit.intercept + R.fit.slope * Math.log(p.tvl) + R.fit.chains_coef * Math.log(Math.max(1, p.chains))));
    return '<tr><td>' + esc(p.slug) + '</td><td>' + money(p.tvl) + '</td><td>' + money(p.mcap) + '</td><td>' + (p.mcap / p.tvl).toFixed(2) + '×</td><td>' + (p.mcap / modelVal).toFixed(2) + '×</td></tr>';
  }).join('');
  var shares = [0.05, 0.07, 0.1, 0.2];
  var deps = [1000, 5000, 10000];
  var netTable = '<tr><th></th>' + deps.map(function (d) { return '<th>$' + d.toLocaleString('en-US') + '</th>'; }).join('') + '</tr>' +
    shares.map(function (s) {
      return '<tr><td>' + Math.round(s * 100) + '% drop</td>' + deps.map(function (d) {
        var net = r.ev * s * d / r.tvl - v.gas_usd;
        var isBoard = s === 0.07 && d === v.deposit_usd;
        return '<td' + (isBoard ? ' class="good"' : '') + '>' + (net >= 0 ? '+' : '−') + '$' + Math.abs(Math.round(net)).toLocaleString('en-US') + '</td>';
      }).join('') + '</tr>';
    }).join('');
  var steps = farmSteps(r).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
  var verdictWord = v.verdict === 'FARM' ? 'farm it' : v.verdict === 'MARGINAL' ? 'marginal' : 'skip it';
  detailEl.innerHTML =
    '<button class="x" id="closeDetail">Close ✕</button>' +
    '<h2>#' + r.rank + ' ' + esc(r.name) + '</h2>' +
    '<p class="dsub">' + esc(r.slug) + ' · ' + esc(r.cat) + ' · ' + esc(r.chains.join(', ')) + ' · records no token · ' +
    (r.wl ? 'on the watchlist' : 'early find') + ' · rank range ' + r.rankLo + '–' + r.rankHi + ' across 200 bootstrap refits</p>' +
    '<div class="dgrid">' +
    '<div><h3>How the figure is made</h3><table>' +
    '<tr><th>Step</th><th>Figure</th><th>Held-out miss</th></tr>' +
    '<tr><td>TVL</td><td>' + moneyFull(r.tvl) + '</td><td></td></tr>' +
    '<tr><td>Flat multiple (starter)</td><td>0.25 × TVL = ' + money(0.25 * r.tvl) + '</td><td>×' + R.fit.starter_miss.toFixed(2) + '</td></tr>' +
    '<tr><td>Size curve</td><td>' + formulaText() + ' → ' + money(launch) + ' (' + mult.toFixed(2) + '× TVL)</td><td>×' + R.fit.blind_miss.toFixed(2) + '</td></tr>' +
    '<tr><td>Log chain count</td><td>kept — ' + R.fit.chains_coef.toFixed(2) + ' × ln(' + r.chains.length + ') = ' + (R.fit.chains_coef * Math.log(Math.max(1, r.chains.length))).toFixed(2) + ' in log</td><td>LOO ×' + R.fit.loo.chains.toFixed(2) + '</td></tr>' +
    '<tr><td>Category offset</td><td>tested, not kept</td><td></td></tr>' +
    '<tr><td>Token odds</td><td>' + odds.toFixed(2) + ' (hazard transform; family ' + (fam >= 0 ? '+' : '') + fam.toFixed(3) + ')</td><td>Brier ' + od.brier.loo.toFixed(3) + ' LOO</td></tr>' +
    '<tr><td><b>Expected value</b></td><td><b>' + moneyFull(r.ev) + '</b></td><td></td></tr>' +
    '<tr><td>P25–P75 range</td><td>' + money(p25) + ' – ' + money(p75) + '</td><td>held out ' + Math.round(R.fit.range_cover.p25 * 100) + '%</td></tr>' +
    '<tr><td>P10–P90 range</td><td>' + money(p10) + ' – ' + money(p90) + '</td><td>held out ' + Math.round(R.fit.range_cover.p90 * 100) + '%</td></tr>' +
    '</table></div>' +
    '<div><h3>Nearest priced peers — same category, nearest by TVL</h3><table>' +
    '<tr><th>Protocol</th><th>TVL</th><th>Market cap</th><th>Multiple</th><th>CAP ÷ MODEL</th></tr>' + peerRows +
    '</table><p class="foot">The fitted multiple for this row is ' + mult.toFixed(2) + '× TVL. CAP ÷ MODEL is the peer\'s market cap over its fitted launch value (TVL rounded to 3 figures); 1.00× is exactly on the line.</p></div>' +
    '<div class="vbox"><h3>Farm verdict — ' + v.verdict + ' (' + verdictWord + ')</h3>' +
    '<p class="big">' + (v.net_usd >= 0 ? '+' : '−') + '$' + Math.abs(Math.round(v.net_usd)).toLocaleString('en-US') + ' net · ' +
    (v.net_usd_per_hour >= 0 ? '+' : '−') + '$' + Math.abs(v.net_usd_per_hour).toFixed(2) + ' / hour</p>' +
    '<table><tr><td>Deposit</td><td>$' + v.deposit_usd.toLocaleString('en-US') + '</td></tr>' +
    '<tr><td>Modelled drop (EV×7%×dep/TVL)</td><td>$' + v.drop_usd.toLocaleString('en-US') + '</td></tr>' +
    '<tr><td>Gas (17 txns on ' + esc(cheapestChain(r.chains)) + ', $' + v.gtx + ' each + $1 in)</td><td>$' + v.gas_usd + '</td></tr>' +
    '<tr><td>Your time (' + v.hours + ' h / 12 wks)</td><td>' + v.hours + ' h</td></tr>' +
    '<tr><td>Same deposit, 4% T-bill, 12 wks</td><td>$' + v.tbill_usd + '</td></tr>' +
    '<tr><td>Net vs T-bill</td><td>' + (v.net_usd - v.tbill_usd >= 0 ? '+' : '−') + '$' + Math.abs(Math.round(v.net_usd - v.tbill_usd)).toLocaleString('en-US') + '</td></tr></table>' +
    '<h3>Net by drop share × deposit</h3><table>' + netTable + '</table>' +
    '<p class="foot">FARM needs the net to beat the T-bill and $25 an hour; the highlighted cell is this plan\'s verdict.</p></div>' +
    '<div class="steps"><h3>How to farm it — 10 steps</h3><ol>' + steps + '</ol></div>' +
    '</div>';
  detailEl.hidden = false;
  document.getElementById('closeDetail').addEventListener('click', function () {
    selectedSlug = null; detailEl.hidden = true; setSolo(false); renderBoard();
  });
  renderBoard();
  if (scroll) detailEl.scrollIntoView({ block: 'start' });
}
function testRow(t) {
  return '<tr><td>' + esc(t.name) + '</td><td class="good">×' + t.fitted.toFixed(2) + '</td><td>' + (t.starter === null ? '—' : '×' + t.starter.toFixed(2)) +
    '</td><td>×' + t.base.toFixed(2) + '</td><td>×' + t.growth.toFixed(2) + '</td><td>×' + t.age.toFixed(2) +
    '</td><td>×' + t.chains.toFixed(2) + '</td><td>×' + t.category.toFixed(2) + '</td><td>' + (t.control === null || t.control === undefined ? '—' : '×' + t.control.toFixed(2)) + '</td></tr>';
}
var dropLis = R.fit.dropped.map(function (d) {
  return '<li><b>' + esc(d.term) + '</b> — A ×' + d.a.toFixed(2) + ' / B ×' + d.b.toFixed(2) + ' / walk-forward ×' + d.walk.toFixed(2) + '</li>';
}).join('');
var bandLabels = ['<180d', '180–364d', '1–2y', '2–3y', '>3y'];
var profRows = od.profile.map(function (p, i) {
  return '<tr><td>' + bandLabels[i] + '</td><td>' + p.toFixed(3) + '</td></tr>';
}).join('');
var offs = od.cat_offsets.slice().sort(function (a, b) { return b[1] - a[1]; });
var offRows = offs.slice(0, 5).concat(offs.slice(-5)).map(function (o) {
  return '<tr><td>' + esc(R.cats[o[0]]) + '</td><td>' + (o[1] >= 0 ? '+' : '') + o[1].toFixed(3) + '</td><td>' + o[2] + '</td></tr>';
}).join('');
document.getElementById('modelCols').innerHTML =
  '<div class="card"><h3>The fit</h3><p>' + formulaText() + ', ' +
  'Huber robust regression on the <b>' + R.fit.reporters + '</b> live-token protocols in launch-comparable businesses. ' +
  'The 23 undated legacy tokens are training data only, down-weighted to 0.25 — their multiples (0.0–19×) are not a new launch, and testing on them moves the miss to ×4.11. ' +
  'Residual sd ' + R.fit.residual_sd.toFixed(2) + ' in log.</p>' +
  '<table><tr><th>Test</th><th>Fitted</th><th>Starter</th><th>Base</th><th>+Growth</th><th>+Age</th><th>+Chains</th><th>+Category</th><th>+Ctrl</th></tr>' +
  R.fit.tests.map(function (t, i) { return testRow({ name: t.name, fitted: t.fitted, starter: t.starter, base: t.base, growth: t.growth, age: t.age, chains: t.chains, category: t.category, control: [R.fit.control.a, R.fit.control.b, R.fit.control.walk][i] }); }).join('') +
  testRow({ name: 'Leave-one-out', fitted: R.fit.loo.fitted, starter: null, base: R.fit.loo.base, growth: R.fit.loo.growth, age: R.fit.loo.age, chains: R.fit.loo.chains, category: R.fit.loo.category, control: R.fit.control.loo }) + '</table>' +
  '<p>Blind miss (median of the three tests) <b class="good">×' + R.fit.blind_miss.toFixed(2) + '</b> vs starter ×' + R.fit.starter_miss.toFixed(2) + '. Leave-one-out ×' + R.fit.loo.fitted.toFixed(2) + ' vs base ×' + R.fit.loo.base.toFixed(2) + '. Held-out median (10 halves) ×' + R.fit.halves.fitted.toFixed(2) + ' vs base ×' + R.fit.halves.base.toFixed(2) + '.</p></div>' +
  '<div class="card"><h3>Terms kept and dropped</h3><ul><li><b>log chain count</b> — kept: leave-one-out ×' + R.fit.kept_terms[0].loo.toFixed(2) + ' vs base ×' + R.fit.loo.base.toFixed(2) + ', walk-forward ×' + R.fit.kept_terms[0].walk.toFixed(2) + ' vs base ×' + R.fit.tests[2].base.toFixed(2) + '.</li>' + dropLis + '</ul>' +
  '<p>A term is kept only if it beats the base on leave-one-out and walk-forward. Log chain count does both; its coefficient is negative on the full fit (−0.30), walk-forward (−0.26) and A (−0.23), near zero on B (−0.03): more chains, a lower multiple of TVL. The category offset wins leave-one-out but ties walk-forward and loses both halves, so it is dropped. Categories differ in launch probability — the odds model keeps shrunk category and family offsets.</p></div>';
document.getElementById('oddsCols').innerHTML =
  '<div class="card"><h3>Age profile F(a) — share recording a token</h3><table><tr><th>Age band</th><th>Share</th></tr>' + profRows +
  '</table><p>Global dated share ' + od.global_share.toFixed(3) + '. Board odds are the hazard transform.</p></div>' +
  '<div class="card"><h3>Category offsets (shrunk, k=20) — largest and smallest</h3><table><tr><th>Category</th><th>Offset</th><th>n</th></tr>' + offRows +
  '</table><p>Brier: leave-one-out <b class="good">' + od.brier.loo.toFixed(3) + '</b> vs base rate ' + od.brier.base_loo.toFixed(3) +
  '; walk-forward <b class="good">' + od.brier.walk.toFixed(3) + '</b> vs base rate ' + od.brier.base_walk.toFixed(3) +
  '; control (another row\'s category) ' + od.brier.control.loo.toFixed(3) + ' / ' + od.brier.control.walk.toFixed(3) +
  '. Dropped: ' + od.dropped.join(', ') + ' — none improved the held-out Brier.</p></div>';
(function scatter() {
  var pts = R.peers.map(function (p) { return { x: Math.log(p[2]), y: Math.log(p[3]) - R.fit.chains_coef * Math.log(Math.max(1, p[4])) }; });
  var xs = pts.map(function (p) { return p.x; }), ys = pts.map(function (p) { return p.y; });
  var x0 = Math.min.apply(null, xs) - 0.5, x1 = Math.max.apply(null, xs) + 0.5;
  var y0 = Math.min.apply(null, ys) - 0.5, y1 = Math.max.apply(null, ys) + 0.5;
  var W = 640, H = 300, P = 34;
  function X(v) { return P + (v - x0) / (x1 - x0) * (W - 2 * P); }
  function Y(v) { return H - P - (v - y0) / (y1 - y0) * (H - 2 * P); }
  var fit = R.fit;
  var yAt = function (x, z) { return Y(fit.intercept + fit.slope * x + z); };
  var line = function (z) {
    return 'M' + X(x0).toFixed(1) + ',' + yAt(x0, z).toFixed(1) +
      ' L' + X(x1).toFixed(1) + ',' + yAt(x1, z).toFixed(1);
  };
  var band = 'M' + X(x0).toFixed(1) + ',' + yAt(x0, T75 * SD).toFixed(1) +
    ' L' + X(x1).toFixed(1) + ',' + yAt(x1, T75 * SD).toFixed(1) +
    ' L' + X(x1).toFixed(1) + ',' + yAt(x1, -T75 * SD).toFixed(1) +
    ' L' + X(x0).toFixed(1) + ',' + yAt(x0, -T75 * SD).toFixed(1) + ' Z';
  var dots = pts.map(function (p) {
    return '<circle cx="' + X(p.x).toFixed(1) + '" cy="' + Y(p.y).toFixed(1) + '" r="2.6" fill="#b7f26d" opacity="0.75"/>';
  }).join('');
  document.getElementById('scatter').innerHTML =
    '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" style="max-width:100%;background:#10160d;border:1px solid #2a3325;border-radius:6px">' +
    '<path d="' + band + '" fill="#b7f26d" opacity="0.08"/>' +
    '<path d="' + line(0) + '" stroke="#b7f26d" stroke-width="2" fill="none"/>' +
    dots +
    '<text x="' + P + '" y="' + (H - 10) + '" fill="#7d8f70" font-size="11">log TVL</text>' +
    '<text x="10" y="' + (P - 8) + '" fill="#7d8f70" font-size="11">log mcap, chain-adjusted</text></svg>';
})();
var neverRows = R.never.map(function (n) {
  return '<tr><td>' + esc(n[0]) + '</td><td>' + money(n[1]) + '</td><td>' + esc(n[2]) + '</td></tr>';
}).join('');
document.getElementById('acctCols').innerHTML =
  '<div class="card"><h3>Set aside, by reason — ' + ig[3] + ' protocols</h3><table><tr><th>Reason</th><th>Count</th></tr>' +
  R.excluded.map(function (e) { return '<tr><td>' + esc(e[0]) + '</td><td>' + e[1] + '</td></tr>'; }).join('') +
  '</table><h3>Biggest protocols left out</h3><table><tr><th>Protocol</th><th>TVL</th><th>Reason</th></tr>' + neverRows + '</table></div>' +
  '<div class="card"><h3>The count</h3><p>' + ig[0] + ' protocols in the snapshot = <b>' + ig[1] + '</b> ranked on the board + <b>' + ig[2] + '</b> live-token + <b>' + ig[3] + '</b> set aside. ' +
  'The board ranks the whole ' + R.watchlist + '-protocol watchlist plus every other rankable pre-token protocol, including the ' + R.early + ' launchable ones above the floor the list leaves out. ' +
  'A protocol is set aside only for a stated reason, and the six biggest are named above.</p>' +
  '<p>The live-token protocols in launch-comparable businesses are the set the model learns from; the ' + R.fit.reporters + ' dated ones with a market cap are the reporters.</p></div>';
var tabs = document.querySelectorAll('.tab');
function showTab(name) {
  tabs.forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === name); });
  ['board', 'model', 'accounting'].forEach(function (t) {
    document.getElementById('tab-' + t).hidden = t !== name;
  });
}
tabs.forEach(function (b) {
  b.addEventListener('click', function () { showTab(b.getAttribute('data-tab')); });
});
[qEl, catSel, sortEl, wlEl, farmEl].forEach(function (el) {
  el.addEventListener('input', renderBoard);
  el.addEventListener('change', renderBoard);
});
document.getElementById('sbDrop').addEventListener('change', function (e) {
  sb.drop = parseFloat(e.target.value); renderBoard(); sbNote();
});
document.getElementById('sbWeeks').addEventListener('change', function (e) {
  sb.weeks = parseInt(e.target.value, 10); renderBoard(); sbNote();
});
document.getElementById('sbHour').addEventListener('change', function (e) {
  sb.hour = parseInt(e.target.value, 10); renderBoard(); sbNote();
});
function sbNote() {
  var def = sb.drop === 0.07 && sb.weeks === 12 && sb.hour === 25;
  document.getElementById('sbNote').textContent = def
    ? ''
    : 'Farm sandbox: ' + Math.round(sb.drop * 100) + '% drop, ' + sb.weeks + ' weeks, $' + sb.hour + ' an hour — the farm plans still use 7% / 12 weeks / $25 an hour.';
}
sbNote();
var params = new URLSearchParams(window.location.search);
if (params.get('q')) qEl.value = params.get('q');
if (params.get('cat')) catSel.value = params.get('cat');
if (params.get('sort')) sortEl.value = params.get('sort');
if (params.get('watchlist') === '1') wlEl.checked = true;
if (params.get('farm') === '1') farmEl.checked = true;
if (params.get('tab')) showTab(params.get('tab'));
renderBoard();
if (params.get('slug')) select(params.get('slug'), false);
})();
