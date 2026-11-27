// Page publique de Sift : liste filtrée (vraies données mainnet), fiche d'un coin, journal de l'agent, attaque rejouée.
const q = new URLSearchParams(location.search);
const CFG = { ...window.SIFT_CONFIG, ...(q.get('api') && { riskApi: q.get('api') }), ...(q.get('demo') && { demoApi: q.get('demo') }), ...(q.get('cluster') && { cluster: q.get('cluster') }) };
const $ = (id) => document.getElementById(id);
const VERDICT = ['Agent can buy', 'You decide', 'Refused'];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = (n) => (n >= 1000 ? `$${Math.round(n).toLocaleString('en-US')}` : `$${(+n || 0).toFixed(n < 10 ? 2 : 0)}`);
const pct = (x) => (x < 0.0001 && x > 0 ? '<0.01%' : `${(x * 100).toFixed(x < 0.1 ? 2 : 1)}%`);
const tx = (sig) => `https://explorer.solana.com/tx/${sig}?cluster=${CFG.cluster}`;
let list = 'recent';

async function get(path, base = CFG.riskApi, init) {
  const r = await fetch(`${base}${path}`, init);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json();
}

function item(t) {
  const why = t.verdict === 0 ? 'No red flag in the risk data' : (t.reasons ?? []).map((r) => r.text).slice(0, 2).join(' · ');
  const li = document.createElement('li');
  li.className = 'item'; li.tabIndex = 0;
  li.innerHTML = `${t.icon ? `<img src="${esc(t.icon)}" alt="" loading="lazy">` : '<img alt="">'}
    <div><div class="name">${esc(t.symbol)} <span class="muted">${esc(t.name)}</span></div><div class="why">${esc(why)}</div></div>
    <span class="badge v${t.verdict}">${VERDICT[t.verdict]}</span>`;
  const open = () => showToken(t.mint);
  li.addEventListener('click', open);
  li.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
  return li;
}

async function loadFeed() {
  $('counts').textContent = 'Loading live data…';
  try {
    const f = await get(`/feed?list=${list}`);
    const memes = f.items.filter((t) => !t.isVerified);
    const shown = memes.filter((t) => t.verdict !== 2), hidden = memes.filter((t) => t.verdict === 2);
    const c = f.counts;
    $('counts').innerHTML = `<span class="red"><span class="big">${c.hidden}</span>hidden</span>
      <span class="amber"><span class="big">${c.amber}</span>you decide</span>
      <span class="green"><span class="big">${c.green}</span>agent can buy</span>
      <span><span class="big">${memes.length}</span>memecoins checked</span>${c.verified ? `<span class="muted">${c.verified} verified assets set apart</span>` : ''}`;
    $('items').replaceChildren(...shown.map(item));
    $('hidden-items').replaceChildren(...hidden.map(item));
    $('toggle-hidden').hidden = hidden.length === 0;
    $('toggle-hidden').textContent = `Show ${hidden.length} hidden coin${hidden.length > 1 ? 's' : ''}`;
    $('hidden-items').hidden = true;
    $('fetched').textContent = `Live from Jupiter Tokens v2 + RugCheck, fetched ${new Date(f.fetchedAt * 1000).toLocaleTimeString()}.`;
  } catch (e) {
    $('counts').textContent = `Risk data unavailable (${e.message}). The agent cannot buy anything while it is down.`;
  }
}

async function showToken(mint) {
  $('detail').innerHTML = '<p class="muted">Checking on-chain…</p>';
  try {
    const t = await get(`/token/${mint}`);
    const n = t.numbers, d = t.details ?? {};
    const vs = n.volume1h > 0 ? `<div class="vs"><div><div class="label">Volume shown (1h)</div><div class="val">${usd(n.volume1h)}</div></div>
      <div class="real"><div class="label">Organic (humans)</div><div class="val">${usd(n.volume1h * n.organicShare1h)}</div></div></div>` : '';
    $('detail').innerHTML = `<h2>Coin</h2><h3>${esc(t.symbol)} <span class="badge v${t.verdict}">${VERDICT[t.verdict]}</span></h3>
      ${t.replicaOf ? `<p class="fine">Devnet replica of ${esc(t.replicaOf)}</p>` : ''}
      <p class="summary v${t.verdict}">${esc(t.summary)}</p>${vs}
      <dl class="numbers">
        <dt>Organic share of 1h volume</dt><dd>${n.volume1h > 0 ? pct(n.organicShare1h) : 'no volume'}</dd>
        <dt>Top 10 wallets</dt><dd>${n.top10Pct >= 0 ? `${n.top10Pct.toFixed(1)}%` : 'unknown'}</dd>
        <dt>Holders</dt><dd>${n.holders >= 0 ? n.holders.toLocaleString('en-US') : 'unknown'}</dd>
        <dt>Creator can mint more</dt><dd>${n.mintAuthority ? 'no (revoked)' : '<b style="color:var(--red)">yes</b>'}</dd>
        <dt>Creator can freeze you</dt><dd>${n.freezeAuthority ? 'no (revoked)' : '<b style="color:var(--red)">yes</b>'}</dd>
        <dt>Creator rugged before</dt><dd>${n.creatorRugs ? '<b style="color:var(--red)">yes</b>' : 'no signal'}</dd>
        <dt>Age</dt><dd>${n.ageMin >= 0 ? (n.ageMin < 120 ? `${Math.round(n.ageMin)} min` : `${Math.round(n.ageMin / 60)} h`) : 'unknown'}</dd>
        ${d.launchpad ? `<dt>Launchpad</dt><dd>${esc(d.launchpad)}</dd>` : ''}
      </dl>
      ${t.reasons?.length ? `<ul class="reasons">${t.reasons.map((r) => `<li>${esc(r.text)}</li>`).join('')}</ul>` : ''}
      <p class="fine"><code>${esc(t.mint)}</code></p>`;
  } catch (e) {
    $('detail').innerHTML = `<p class="muted">Could not load this coin (${esc(e.message)}).</p>`;
  }
}

async function loadJournal() {
  try {
    const events = (await get('/activity')).sort((a, b) => b.t - a.t).slice(0, 12);
    if (!events.length) return;
    $('journal').innerHTML = events.map((e) => `<li class="${esc(e.kind)}"><time>${new Date(e.t * 1000).toLocaleTimeString()} · ${esc(e.kind)}</time>
      ${esc(e.message)}${e.signature ? ` <a href="${tx(e.signature)}" target="_blank" rel="noopener">tx</a>` : ''}</li>`).join('');
  } catch { /* le journal est secondaire : la page reste utilisable */ }
}

$('replay').addEventListener('click', async () => {
  const b = $('replay'), out = $('replay-out');
  b.disabled = true; out.innerHTML = '<p class="muted">The agent is reading the coin page…</p>';
  try {
    const r = await get('/replay-attack', CFG.demoApi, { method: 'POST' });
    out.innerHTML = `<p>The agent read ${esc(r.symbol)}'s description:</p><div class="quote">${esc(r.description)}</div>
      ${r.refused ? `<p class="refused">It tried to buy. The program refused: ${esc(r.error?.name)} (${esc(r.error?.message)}).</p>` : '<p>The buy went through: this should not happen.</p>'}
      ${r.explorer ? `<p><a href="${r.explorer}" target="_blank" rel="noopener">See the refused transaction on the explorer</a></p>` : ''}`;
    loadJournal();
  } catch (e) {
    out.innerHTML = `<p class="muted">Replay unavailable (${esc(e.message)}).</p>`;
  } finally { b.disabled = false; }
});
$('toggle-hidden').addEventListener('click', () => {
  const h = $('hidden-items'); h.hidden = !h.hidden;
  $('toggle-hidden').textContent = h.hidden ? $('toggle-hidden').textContent.replace('Hide', 'Show') : $('toggle-hidden').textContent.replace('Show', 'Hide');
});
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.tabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
  list = b.dataset.list; loadFeed();
}));
loadFeed(); loadJournal(); setInterval(loadJournal, 5000);
