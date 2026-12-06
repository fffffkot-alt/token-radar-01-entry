// Token Radar dashboard: renders window.RADAR (written by main.ts as data.js).
// No fetch, no network. State lives in the URL hash so a view can be linked:
//   #detail-<slug>   a protocol's detail view
//   #cat-<Category>  the board filtered to one category
//   #live            the already-trades view
'use strict';

const D = window.RADAR || { rows: [], live: [], watchlist: [], watchlist_size: 0, board_size: 0, early_size: 0, live_size: 0 };

const $ = (id) => document.getElementById(id);
const money = (n) => n >= 1e9 ? '$' + (n / 1e9).toFixed(2) + 'B'
  : n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M'
  : n >= 1e3 ? '$' + (n / 1e3).toFixed(0) + 'K' : '$' + n;
const pct = (n) => n === null || n === undefined ? '—'
  : (n > 0 ? '+' : '') + n.toFixed(1) + '%';
const pctClass = (n) => n === null || n === undefined ? 'flat' : n > 0 ? 'up' : n < 0 ? 'down' : 'flat';
const ageText = (d) => d === null || d === undefined ? 'unknown listing date'
  : d >= 365 ? (d / 365).toFixed(1) + ' yrs with no token' : d + ' days with no token';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The board's rows, in rank order, each with its watchlist flag attached. */
const watchSet = new Set(D.watchlist || []);
const rows = D.rows.map((r) => ({ ...r, isWatch: watchSet.has(r.slug) }));

function fillSelect(el, values) {
  values.forEach((v) => {
    const o = document.createElement('option');
    o.value = v; o.textContent = v; el.appendChild(o);
  });
}
fillSelect($('cat'), [...new Set(rows.map((r) => r.category || 'Uncategorised'))].sort());
fillSelect($('chain'), [...new Set(rows.flatMap((r) => r.chains))].sort());

function filtered() {
  const q = $('q').value.trim().toLowerCase();
  const cat = $('cat').value;
  const chain = $('chain').value;
  const wo = $('watchonly').checked;
  const sort = $('sort').value;
  let out = rows.filter((r) =>
    (!q || r.name.toLowerCase().includes(q) || r.slug.includes(q)) &&
    (!cat || (r.category || 'Uncategorised') === cat) &&
    (!chain || r.chains.includes(chain)) &&
    (!wo || r.isWatch));
  const by = {
    rank: (a, b) => a.rank - b.rank,
    tvl: (a, b) => b.tvl_usd - a.tvl_usd,
    growth: (a, b) => (b.change_7d ?? -1e9) - (a.change_7d ?? -1e9),
    age: (a, b) => (b.age_days ?? -1) - (a.age_days ?? -1),
    name: (a, b) => a.name.localeCompare(b.name),
  }[sort];
  return out.sort(by);
}

function renderBoard() {
  const list = filtered();
  $('count').textContent = list.length + ' of ' + rows.length + ' protocols'
    + ($('watchonly').checked ? ' (watchlist only)' : '')
    + ($('cat').value ? ' · ' + $('cat').value : '')
    + ($('chain').value ? ' · ' + $('chain').value : '');
  $('rows').innerHTML = list.map((r) => '<tr data-slug="' + esc(r.slug) + '">' +
    '<td class="num">' + r.rank + '</td>' +
    '<td><span class="name">' + esc(r.name) + '</span><br><span class="slug">' + esc(r.slug) + '</span>' +
    (r.isWatch ? ' <span class="badge watch">watchlist</span>' : '') + '</td>' +
    '<td>' + esc(r.category || '—') + '</td>' +
    '<td>' + r.chains.slice(0, 3).map((c) => '<span class="badge">' + esc(c) + '</span>').join('') +
    (r.chains.length > 3 ? '<span class="badge">+' + (r.chains.length - 3) + '</span>' : '') + '</td>' +
    '<td class="num">' + money(r.tvl_usd) + '</td>' +
    '<td class="num ' + pctClass(r.change_7d) + '">' + pct(r.change_7d) + '</td>' +
    '<td class="num"><strong>' + money(r.implied_value_usd) + '</strong></td>' +
    '<td class="num">' + r.comparable_ratio.toFixed(3) + ' <span class="slug">(n=' + r.comparable_n + ')</span></td>' +
    '</tr>').join('');
}

function renderLive() {
  $('liverows').innerHTML = D.live.map((r) => '<tr>' +
    '<td><span class="name">' + esc(r.name) + '</span><br><span class="slug">' + esc(r.slug) + '</span></td>' +
    '<td>' + esc(r.category || '—') + '</td>' +
    '<td>' + r.chains.slice(0, 3).map((c) => '<span class="badge">' + esc(c) + '</span>').join('') + '</td>' +
    '<td class="num">' + money(r.tvl_usd) + '</td>' +
    '<td class="num"><strong>' + money(r.mcap_usd || 0) + '</strong></td>' +
    '<td class="num ' + pctClass(r.change_7d) + '">' + pct(r.change_7d) + '</td>' +
    '</tr>').join('');
}

function showDetail(slug) {
  const r = rows.find((x) => x.slug === slug);
  const det = $('detail');
  if (!r) { det.hidden = true; return; }
  document.querySelectorAll('#rows tr').forEach((tr) => tr.classList.toggle('sel', tr.dataset.slug === slug));
  $('d-name').textContent = '#' + r.rank + ' ' + r.name;
  $('d-meta').textContent = r.slug + ' · ' + (r.category || 'Uncategorised') + ' · '
    + r.chains.join(', ') + ' · TVL ' + money(r.tvl_usd) + ' · 7d ' + pct(r.change_7d)
    + ' · ' + ageText(r.age_days) + (r.isWatch ? ' · on the watchlist' : '');
  const base = r.tvl_usd * r.comparable_ratio;
  $('d-model').innerHTML = [
    ['Implied value', '<strong>' + money(r.implied_value_usd) + '</strong>'],
    ['TVL × comparable ratio', money(Math.round(base)) + '  (' + r.comparable_ratio.toFixed(3) + ', n=' + r.comparable_n + ')'],
    ['Growth multiplier', '×' + r.growth_multiplier.toFixed(3) + '  (7d ' + pct(r.change_7d) + ')'],
    ['Seasoning multiplier', '×' + r.season_multiplier.toFixed(3) + '  (' + ageText(r.age_days) + ')'],
    ['Breadth multiplier', '×' + r.breadth_multiplier.toFixed(3) + '  (' + r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + ')'],
  ].map(([k, v]) => '<div><dt>' + k + '</dt><dd>' + v + '</dd></div>').join('');
  $('d-note').textContent = r.name + ' records no token. The comparable ratio is the shrunk median '
    + 'market-cap / TVL of live-token protocols in its category, so the value follows from the '
    + 'snapshot’s own figures — not from a list of names. It is not a prediction that a token comes.';
  $('d-steps').innerHTML = r.farm_steps.map((s) => '<li>' + esc(s) + '</li>').join('');
  det.hidden = false;
  det.scrollIntoView({ block: 'start' });
}

function showTab(live) {
  $('view-board').hidden = live;
  $('view-live').hidden = !live;
  $('tab-board').classList.toggle('on', !live);
  $('tab-live').classList.toggle('on', live);
  if (live) renderLive();
}

/** Read the hash and apply it: detail, category filter, or the live tab. */
function applyHash() {
  const h = decodeURIComponent(location.hash || '');
  if (h.startsWith('#detail-')) { showTab(false); showDetail(h.slice(8)); return; }
  if (h.startsWith('#cat-')) { showTab(false); $('cat').value = h.slice(5); renderBoard(); return; }
  if (h === '#live') { showTab(true); return; }
  showTab(false); renderBoard();
}

$('asof').textContent = D.as_of || '—';
$('modelver').textContent = D.model_version || '—';
$('stat-watch').textContent = D.watchlist_size;
$('stat-board').textContent = D.board_size;
$('stat-early').textContent = D.early_size;
$('stat-live').textContent = D.live_size;

['q', 'cat', 'chain', 'watchonly', 'sort'].forEach((id) =>
  $(id).addEventListener('input', () => { $('detail').hidden = true; renderBoard(); }));
$('rows').addEventListener('click', (e) => {
  const tr = e.target.closest('tr[data-slug]');
  if (tr) location.hash = '#detail-' + tr.dataset.slug;
});
$('detail-close').addEventListener('click', () => { location.hash = '#board'; $('detail').hidden = true; });
$('tab-board').addEventListener('click', () => { location.hash = '#board'; });
$('tab-live').addEventListener('click', () => { location.hash = '#live'; });
window.addEventListener('hashchange', applyHash);

renderBoard();
applyHash();
