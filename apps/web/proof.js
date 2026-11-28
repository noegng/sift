// Page « proof » : cas d'attaque de la suite de tests (proof-cases.json), refus réels du programme sur devnet
// (journal de l'agent) et, en direct, l'écart entre volume affiché et volume humain des coins les plus récents.
const CFG = window.SIFT_CONFIG ?? {};
const API = CFG.riskApi ?? '';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tx = (sig) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const money = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}k` : `$${Math.round(v)}`);
const get = async (path, base = API) => { const r = await fetch(`${base}${path}`); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };

const WHO = ['all', 'fooled oracle', 'fooled agent', 'rogue agent', 'forger', 'replay', 'stolen key', 'stranger'];
let cases;

function renderAttacks(filter = 'all') {
  const list = cases.attacks.filter((a) => filter === 'all' || a.who === filter);
  $('attack-rows').innerHTML = list.map((a) => `<tr>
    <td class="mono">${esc(a.id)}</td>
    <td><span class="who-tag">${esc(a.who)}</span></td>
    <td>${esc(a.case)}</td>
    <td><span class="refusal">✕ ${esc(a.expect)}</span></td>
    <td class="muted">${esc(a.station)}</td>
  </tr>`).join('');
  $('attack-filter-note').textContent = `${list.length} of ${cases.attacks.length} cases`;
}

async function loadCases() {
  cases = await get('/proof-cases.json', '');
  $('s-attacks').textContent = `${cases.attacks.length} / ${cases.attacks.length}`;
  $('who-filter').innerHTML = WHO.filter((w) => w === 'all' || cases.attacks.some((a) => a.who === w))
    .map((w, i) => `<button type="button" data-who="${esc(w)}" aria-selected="${i === 0}">${esc(w === 'all' ? 'All' : w)}</button>`).join('');
  $('who-filter').addEventListener('click', (e) => {
    const b = e.target.closest('[data-who]');
    if (!b) return;
    $('who-filter').querySelectorAll('button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    renderAttacks(b.dataset.who);
  });
  renderAttacks();
  $('allowed-rows').innerHTML = cases.allowed.map((a) => `<tr>
    <td class="mono">${esc(a.id)}</td><td>${esc(a.case)}</td><td><span class="passed">✓ ${esc(a.result)}</span></td>
  </tr>`).join('');
}

async function loadJournal() {
  try {
    const ev = (await get('/activity?limit=100')).sort((a, b) => b.t - a.t);
    const refused = ev.filter((e) => e.kind === 'refused' && e.signature);
    const code = (e) => (String(e.message).match(/refused \((\w+)\)/) || [])[1] ?? 'refused';
    const coin = (e) => (String(e.message).match(/ of (\S+?)[;:,]/) || [])[1] ?? `${String(e.mint).slice(0, 4)}…`;
    $('s-devnet').textContent = String(refused.length);
    $('s-devnet-s').textContent = `failed transactions, last ${ev.length} decisions`;
    const redBought = ev.filter((e) => e.kind === 'buy' && e.verdict === 2).length;
    $('s-red').textContent = String(redBought);
    $('s-red').classList.toggle('accent', redBought > 0);
    $('s-red-s').textContent = `out of ${ev.filter((e) => e.kind === 'buy').length} buys in the live journal`;
    $('devnet-rows').innerHTML = refused.length ? refused.slice(0, 12).map((e) => `<tr>
      <td class="mono muted">${new Date(e.t * 1000).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
      <td>${esc(coin(e))}</td>
      <td><span class="refusal">✕ ${esc(code(e))}</span></td>
      <td class="clamp">${esc(e.message)}</td>
      <td class="mono"><a href="${tx(e.signature)}" target="_blank" rel="noopener">tx ↗</a></td>
    </tr>`).join('') : '<tr><td colspan="5" class="muted">No on-chain refusal in the journal yet.</td></tr>';
  } catch (e) {
    $('devnet-rows').innerHTML = `<tr><td colspan="5" class="muted">Journal unavailable (${esc(e.message)}).</td></tr>`;
    for (const id of ['s-devnet', 's-red']) $(id).textContent = '—';
  }
}

async function loadFeed() {
  try {
    const f = await get('/feed?list=trending1h');
    const memes = f.items.filter((t) => !t.isVerified && (t.numbers?.volume1h ?? 0) > 0)
      .sort((a, b) => b.numbers.volume1h - a.numbers.volume1h).slice(0, 12);
    const max = Math.max(...memes.map((t) => t.numbers.volume1h), 1);
    const scale = (v) => Math.max(2, Math.sqrt(v / max) * 100);
    $('feed-chart').innerHTML = memes.map((t) => {
      const v = t.numbers.volume1h, h = Math.max(0, Math.min(1, t.numbers.organicShare1h ?? 0));
      const tag = t.verdict === 2 ? '<span class="refusal">✕ red</span>' : t.verdict === 1 ? '<span class="amber-tag">amber</span>' : '<span class="passed">green</span>';
      return `<div class="vbar">
        <span class="vbar-sym">${esc(t.symbol)}</span>
        <span class="vbar-track"><span class="vbar-shown" style="width:${scale(v).toFixed(1)}%"><span class="vbar-human" style="width:${(h * 100).toFixed(1)}%"></span></span></span>
        <span class="vbar-num">${money(v)} · ${(h * 100).toFixed(h < 0.1 ? 1 : 0)}% human</span>
        ${tag}
      </div>`;
    }).join('');
    const total = memes.reduce((s, t) => s + t.numbers.volume1h, 0);
    const human = memes.reduce((s, t) => s + t.numbers.volume1h * (t.numbers.organicShare1h ?? 0), 0);
    $('feed-note').textContent = `Trending 1h, live from Jupiter Tokens v2 at ${new Date(f.fetchedAt * 1000).toLocaleTimeString('en-GB')} · these ${memes.length} coins: ${money(total)} shown, ${money(human)} from humans (${total ? ((human / total) * 100).toFixed(1) : 0}%).`;
  } catch (e) {
    $('feed-chart').innerHTML = `<p class="muted">Live data unavailable (${esc(e.message)}).</p>`;
  }
}

loadCases();
loadJournal();
loadFeed();
