// Sift : page publique. Données réelles (serveur de risque + journal de l'agent sur devnet), rien d'inventé.
{
const q = new URLSearchParams(location.search);
const CFG = { riskApi: '', demoApi: '', cluster: 'devnet', ...window.SIFT_CONFIG };
if (q.get('api')) CFG.riskApi = q.get('api');
if (q.get('demo')) CFG.demoApi = q.get('demo');
if (q.get('cluster')) CFG.cluster = q.get('cluster');
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `$${Math.round(n / 1e3)}k` : `$${Math.round(n).toLocaleString('en-US')}`);
const pct = (x) => (x > 0 && x < 0.0001 ? '<0.01%' : `${(x * 100).toFixed(x < 0.1 ? 2 : 1)}%`);
const txUrl = (sig) => `https://explorer.solana.com/tx/${sig}?cluster=${CFG.cluster}`;
const BADGE = ['Agent can buy', 'You decide', 'Refused'];
let list = 'recent', selectedMint = null;

// Dans l'ordre exact de `buy` (programs/guard/src/lib.rs) : kill, lecture du mint, attestation, verdict, limites, ordre.
const STATIONS = [
  { t: 'Agent signs', p: 'The agent key can only ask the program to buy or sell. A killed vault stops here.', who: 'agent' },
  { t: 'Mint read on-chain', p: 'No mint or freeze authority, no Token-2022 trap. The server cannot fake this.', who: 'program' },
  { t: 'Signed attestation', p: 'Ed25519 signature from the risk oracle, for this vault and this coin, under two minutes old.', who: 'program' },
  { t: 'Verdict', p: 'Green goes on. Amber waits for the owner. Red stops here.', who: 'program' },
  { t: "Owner's limits", p: 'Price collar, per-trade cap, daily budget.', who: 'program' },
  { t: 'Order on Manifest', p: 'Filled now or cancelled, never left on the book.', who: 'Manifest' },
];
const STOP_AT = {
  Killed: 0,
  MintAuthorityActive: 1, FreezeAuthorityActive: 1, NotATokenMint: 1, MintMarketMismatch: 1, NotAManifestMarket: 1,
  PermanentDelegate: 1, TransferHook: 1, NonTransferable: 1, DefaultFrozen: 1, HighTransferFee: 1,
  NoAttestation: 2, BadAttestation: 2, WrongOracle: 2, AttestationMintMismatch: 2, AttestationExpired: 2, AttestationConfigMismatch: 2,
  TokenFlagged: 3, NeedsOwnerApproval: 3, NotAmberVerdict: 3,
  OutsideCollar: 4, TooBig: 4, DailyBudgetExceeded: 4, BadExponent: 4, PriceOverflow: 4, BudgetOverflow: 4,
};

async function get(path, base = CFG.riskApi, init) {
  const r = await fetch(`${base}${path}`, init);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

/** Dessine le point de contrôle pour une décision : stations franchies, arrêt, ou attente du propriétaire. */
function drawGate(decision) {
  let state = STATIONS.map(() => 'idle'), head = '', cls = '';
  if (decision) {
    const { kind, error, onchain } = decision;
    if (kind === 'buy') { state = state.map(() => 'pass'); head = 'Bought: every check passed.'; cls = 'pass'; }
    else if (kind === 'approval') { state = ['pass', 'pass', 'pass', 'wait', 'skip', 'skip']; head = 'Amber: waiting for the owner on the phone.'; cls = 'wait'; }
    else if (kind === 'refused' && onchain && error in STOP_AT) {
      const s = STOP_AT[error];
      state = state.map((_, i) => (i < s ? 'pass' : i === s ? 'stop' : 'skip'));
      head = `Refused by the program at "${STATIONS[s].t}" (${error}).`; cls = 'stop';
    } else if (kind === 'refused') { state = ['stop', 'skip', 'skip', 'skip', 'skip', 'skip']; head = 'The agent read the verdict and did not send the order.'; cls = 'stop'; }
  }
  $('gate').innerHTML = STATIONS.map((st, i) => `<li class="station ${state[i]}"><div class="dot">${state[i] === 'pass' ? '✓' : state[i] === 'stop' ? '✕' : state[i] === 'wait' ? '…' : i + 1}</div>
    <h3>${esc(st.t)}</h3><p>${esc(st.p)}</p><span class="who">${esc(st.who)}</span></li>`).join('');
  if (!decision) { $('gate-foot').innerHTML = '<span class="muted">Select a decision in the agent journal, or replay the attack.</span>'; return; }
  $('gate-foot').innerHTML = `<div class="verdict ${cls}">${esc(head)}</div>
    <div>${esc(decision.message)}</div>${decision.quote ? `<p class="quote">${esc(decision.quote)}</p>` : ''}
    ${decision.signature ? `<p><a href="${txUrl(decision.signature)}" target="_blank" rel="noopener">Open the transaction in the explorer</a></p>` : ''}`;
}
const fromEvent = (e) => ({ kind: e.kind, message: e.message, signature: e.signature, onchain: !!e.signature,
  error: (String(e.message).match(/refused \((\w+)\)/) || [])[1] });

function row(t) {
  const why = t.verdict === 0 ? 'No red flag in the risk data' : (t.reasons ?? []).map((r) => r.text).slice(0, 2).join(' · ');
  return `<li class="row" tabindex="0" data-mint="${esc(t.mint)}" ${t.mint === selectedMint ? 'aria-current="true"' : ''}>
    ${t.icon ? `<img src="${esc(t.icon)}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'ph'}))">` : '<span class="ph"></span>'}
    <div><div class="name">${esc(t.symbol)}${t.name && t.name.toLowerCase() !== String(t.symbol).toLowerCase() ? `<span>${esc(t.name)}</span>` : ''}</div><div class="why">${esc(why)}</div></div>
    <span class="pill v${t.verdict}">${BADGE[t.verdict]}</span></li>`;
}

async function loadFeed() {
  $('tally').textContent = '';
  try {
    const f = await get(`/feed?list=${list}`);
    const memes = f.items.filter((t) => !t.isVerified);
    const shown = memes.filter((t) => t.verdict !== 2), hidden = memes.filter((t) => t.verdict === 2);
    const c = f.counts;
    $('tally').innerHTML = `<span class="r"><b>${c.red}</b>refused</span><span class="a"><b>${c.amber}</b>you decide</span><span class="g"><b>${c.green}</b>agent can buy</span>${c.verified ? `<span>${c.verified} verified assets set apart</span>` : ''}`;
    $('rows').innerHTML = shown.length ? shown.map(row).join('') : '<li class="empty">No coin left once the red ones are hidden.</li>';
    $('hidden-rows').innerHTML = hidden.map(row).join('');
    $('hidden-rows').hidden = true;
    $('toggle-hidden').hidden = !hidden.length;
    $('toggle-hidden').textContent = `Show the ${hidden.length} refused coin${hidden.length > 1 ? 's' : ''}`;
    $('fetched').textContent = `Live from Jupiter Tokens v2 and RugCheck at ${new Date(f.fetchedAt * 1000).toLocaleTimeString('en-GB')}. A coin we cannot fully check is amber, never green.`;
    // Premier affichage : on ouvre la fiche du premier coin refusé (le cas le plus parlant), sinon du premier coin.
    if (!selectedMint && (hidden[0] || shown[0])) showToken((hidden[0] || shown[0]).mint);
    if (list === 'recent') {
      $('slab-num').textContent = `${c.red} / ${memes.length}`;
      $('slab-text').textContent = `of the newest Solana coins are rated red right now. Your agent cannot buy them.`;
    }
  } catch (e) {
    $('rows').innerHTML = `<li class="empty">Risk data unavailable (${esc(e.message)}). While it is down, the agent cannot buy anything.</li>`;
    if (list === 'recent') { $('slab-num').textContent = '–'; $('slab-text').textContent = 'Risk data unavailable: no attestation, so no buy.'; }
  }
}

async function showToken(mint) {
  selectedMint = mint;
  document.querySelectorAll('.row').forEach((r) => r.toggleAttribute('aria-current', r.dataset.mint === mint));
  $('detail').innerHTML = '<h2>Why this badge</h2><p class="muted">Reading the mint on-chain…</p>';
  try {
    const t = await get(`/token/${encodeURIComponent(mint)}`);
    const n = t.numbers, d = t.details ?? {};
    const human = n.volume1h * n.organicShare1h;
    const bars = [];
    if (n.volume1h > 0) {
      bars.push(`<div><div class="bar-label">Volume shown, last hour<b>${money(n.volume1h)}</b></div><div class="track"><div class="fill" style="width:100%"></div></div></div>`);
      bars.push(`<div><div class="bar-label">Of which from humans (Jupiter organic)<b>${money(human)} · ${pct(n.organicShare1h)}</b></div><div class="track"><div class="fill human" style="width:${Math.max(0.5, n.organicShare1h * 100)}%"></div></div></div>`);
    }
    if (n.top10Pct >= 0) bars.push(`<div><div class="bar-label">Supply held by the 10 largest wallets<b>${n.top10Pct.toFixed(1)}%</b></div><div class="track"><div class="fill" style="width:${Math.min(100, n.top10Pct)}%"></div></div></div>`);
    const yes = '<span class="bad">yes</span>';
    $('detail').innerHTML = `<h2>Why this badge</h2>
      <div class="sym">${esc(t.symbol)} <span class="pill v${t.verdict}">${BADGE[t.verdict]}</span></div>
      ${t.replicaOf ? `<p class="fine">Devnet replica of mainnet coin ${esc(t.replicaOf)}</p>` : ''}
      <p class="summary v${t.verdict}">${esc(t.summary)}</p>
      <div class="bars">${bars.join('')}</div>
      <dl class="facts">
        <dt>Holders</dt><dd>${n.holders >= 0 ? n.holders.toLocaleString('en-US') : 'unknown'}</dd>
        <dt>Creator can mint more</dt><dd>${n.mintAuthority ? 'no' : yes}</dd>
        <dt>Creator can freeze your tokens</dt><dd>${n.freezeAuthority ? 'no' : yes}</dd>
        <dt>Creator rugged before</dt><dd>${n.creatorRugs ? yes : 'no signal'}</dd>
        <dt>Age</dt><dd>${n.ageMin < 0 ? 'unknown' : n.ageMin < 120 ? `${Math.round(n.ageMin)} min` : n.ageMin < 2880 ? `${Math.round(n.ageMin / 60)} h` : `${Math.round(n.ageMin / 1440)} days`}</dd>
        ${d.launchpad ? `<dt>Launchpad</dt><dd>${esc(d.launchpad)}</dd>` : ''}
      </dl>
      ${t.reasons?.length ? `<ul class="reasons">${t.reasons.map((r) => `<li>${esc(r.text)}</li>`).join('')}</ul>` : ''}
      <p class="fine"><code>${esc(t.mint)}</code></p>`;
  } catch (e) {
    $('detail').innerHTML = `<h2>Why this badge</h2><p class="muted">Could not load this coin (${esc(e.message)}).</p>`;
  }
}

let events = [];
async function loadJournal() {
  try {
    events = (await get('/activity')).sort((a, b) => b.t - a.t).slice(0, 12);
    if (!events.length) return;
    $('journal-list').innerHTML = events.map((e, i) => `<li class="entry ${esc(e.kind)}" data-i="${i}" tabindex="0">
      <div class="meta"><b>${esc(e.kind)}</b><span>${new Date(e.t * 1000).toLocaleString('en-GB', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}</span></div>
      <div>${esc(e.message)}</div>${e.signature ? `<a href="${txUrl(e.signature)}" target="_blank" rel="noopener">Transaction</a>` : ''}</li>`).join('');
  } catch { /* le journal est secondaire */ }
}

$('replay').addEventListener('click', async () => {
  const b = $('replay');
  b.disabled = true; b.textContent = 'The agent is reading the coin…';
  try {
    const r = await get('/replay-attack', CFG.demoApi, { method: 'POST' });
    drawGate({ kind: r.refused ? 'refused' : 'buy', onchain: !!r.signature, error: r.error?.name, signature: r.signature,
      message: `The agent read ${r.symbol}'s description, believed it and tried to buy.${r.refused ? ` The program said: ${r.error?.message}.` : ''}`, quote: r.description });
    loadJournal();
  } catch (e) {
    $('gate-foot').innerHTML = `<span class="muted">Replay unavailable right now (${esc(e.message)}). Try again in a few seconds.</span>`;
  } finally { b.disabled = false; b.textContent = 'Replay the attack'; }
});
const pick = (el) => { if (el?.dataset.mint) { showToken(el.dataset.mint); if (innerWidth < 860) $('detail').scrollIntoView({ block: 'start' }); } if (el?.dataset.i) { drawGate(fromEvent(events[+el.dataset.i])); $('gate-title').scrollIntoView(); } };
for (const id of ['rows', 'hidden-rows', 'journal-list']) {
  $(id).addEventListener('click', (e) => { if (!e.target.closest('a')) pick(e.target.closest('[data-mint],[data-i]')); });
  $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') pick(e.target.closest('[data-mint],[data-i]')); });
}
$('toggle-hidden').addEventListener('click', () => {
  const h = $('hidden-rows'); h.hidden = !h.hidden;
  $('toggle-hidden').textContent = $('toggle-hidden').textContent.replace(h.hidden ? 'Hide' : 'Show', h.hidden ? 'Show' : 'Hide');
});
document.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.seg button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
  list = b.dataset.list; loadFeed();
}));

drawGate(null);
loadFeed();
loadJournal().then(() => { const last = events.find((e) => e.kind === 'refused' && e.signature) ?? events[0]; if (last) drawGate(fromEvent(last)); });
setInterval(loadJournal, 8000);
}
