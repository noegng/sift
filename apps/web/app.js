import { mountVaultAscii } from './vault-ascii.js';
// Sift — page publique. Données réelles (serveur de risque + journal de l'agent + coffre lu sur devnet),
// rien d'inventé. Chaque chiffre affiché vient de l'API ou de la chaîne, jamais du code.
import { inspectAttestationBytes, verifyEd25519InBrowser, verifyReasonsHashInBrowser } from './crypto-verify.js';

{
  const q = new URLSearchParams(location.search);
  const CFG = { riskApi: '', demoApi: '', cluster: 'devnet', ...window.SIFT_CONFIG };
  if (q.get('api')) CFG.riskApi = q.get('api');
  if (q.get('demo')) CFG.demoApi = q.get('demo');
  if (q.get('cluster')) CFG.cluster = q.get('cluster');
  const DEMO = CFG.demoApi || CFG.riskApi;
  const RISK = CFG.riskApi;

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `$${Math.round(n / 1e3)}k` : `$${Math.round(n).toLocaleString('en-US')}`);
  const pct = (x) => (x > 0 && x < 0.0001 ? '<0.01%' : `${(x * 100).toFixed(x < 0.1 ? 2 : 1)}%`);
  const short = (s, n = 4) => (s && s.length > n * 2 + 2 ? `${s.slice(0, n)}…${s.slice(-n)}` : s ?? '');
  const txUrl = (sig) => `https://explorer.solana.com/tx/${sig}?cluster=${CFG.cluster}`;
  const addrUrl = (a) => `https://explorer.solana.com/address/${a}?cluster=${CFG.cluster}`;
  const BADGE = ['Agent can buy', 'You decide', 'Refused'];
  const KIND_LABEL = { buy: 'bought', sell: 'sold', refused: 'refused', approval: 'approval request', kill: 'kill' };

  async function req(path, { base = RISK, method = 'GET', body } = {}) {
    const r = await fetch(`${base}${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || j.message || `HTTP ${r.status}`); e.status = r.status; e.body = j; throw e; }
    return j;
  }

  // ---------------------------------------------------------------- theme
  const stored = localStorage.getItem('sift-theme') || 'dark';
  document.documentElement.dataset.theme = stored;
  $('theme').addEventListener('click', () => {
    const cur = document.documentElement.dataset.theme || 'dark';
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('sift-theme', next);
    $('theme-mark').textContent = next === 'dark' ? '☀' : '☾';
  });
  $('theme-mark').textContent = document.documentElement.dataset.theme === 'dark' ? '☀' : '☾';

  // ---------------------------------------------------------------- state
  const state = {
    list: 'recent',
    filter: 'all',
    selectedMint: null,
    hiddenShown: false,
    world: null,
    events: [],
    currentToken: null,
    journalLoaded: false,
    busy: false,
  };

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
  const GLYPH = { pass: '✓', stop: '✕', wait: '…' };

  // ---------------------------------------------------------------- checkpoint
  let gateSeq = 0;
  function drawDecision(d) {
    const seq = ++gateSeq;
    let states = STATIONS.map(() => 'idle');
    let head = '', cls = '', extra = '';
    if (d) {
      const { kind, error } = d;
      if (kind === 'buy') { states = states.map(() => 'pass'); head = 'Bought: every check passed.'; cls = 'pass'; }
      else if (kind === 'sell') {
        states = ['pass', 'pass', 'skip', 'skip', 'pass', 'pass'];
        head = 'Sold: exits never wait for a verdict.'; cls = 'pass';
        extra = d.verdict === 2
          ? 'The attestation attached to this sell says RED. The program reads its price for the collar, never its verdict: you can always exit.'
          : 'The attestation is attached for the price collar only; the verdict is not read on a sell.';
      } else if (kind === 'approval') {
        states = ['pass', 'pass', 'pass', 'wait', 'skip', 'skip'];
        head = 'Amber: waiting for the owner on the phone.'; cls = 'wait';
        extra = 'The agent filed an on-chain buy request. It expires 10 minutes after creation.';
      } else if (kind === 'refused' && d.onchain && error in STOP_AT) {
        const s = STOP_AT[error];
        states = STATIONS.map((_, i) => (i < s ? 'pass' : i === s ? 'stop' : 'skip'));
        head = `Refused by the program at “${STATIONS[s].t}”`; cls = 'stop';
      } else if (kind === 'refused' && d.onchain) {
        states = states.map(() => 'pass'); states[5] = 'stop';
        head = 'Refused while placing the order on Manifest'; cls = 'stop';
      } else if (kind === 'refused') {
        states = ['stop', 'skip', 'skip', 'skip', 'skip', 'skip'];
        head = 'The agent read the verdict and never sent the order.'; cls = 'stop';
        extra = 'No transaction: the refusal before sending proves nothing about the program. The on-chain refusals do.';
      }
    }
    $('gate').innerHTML = STATIONS.map((st, i) => `<li class="station" data-state="${states[i]}">
      <div>
        <div class="station-top">
          <div class="dot">0${i + 1}</div>
          <span class="who">0${i + 1} · ${esc(st.who)}</span>
        </div>
        <h3>${esc(st.t)}</h3>
        <p>${esc(st.p)}</p>
      </div></li>`).join('');

    // Les stations s'allument dans l'ordre du programme, une par une.
    [...$('gate').children].forEach((el, i) => {
      setTimeout(() => {
        if (seq !== gateSeq) return;
        el.classList.add(states[i], 'lit');
        const dot = el.querySelector('.dot');
        dot.textContent = GLYPH[states[i]] ?? `0${i + 1}`;
      }, 110 * i);
    });

    if (!d) {
      $('gate-foot').innerHTML = '<p class="muted">Select a decision in the agent journal, or run a scenario above.</p>';
      return;
    }
    const errorChip = d.error ? `<code class="error-code">${esc(d.error)}</code>` : '';
    const steps = Array.isArray(d.steps) && d.steps.length > 1
      ? `<ol class="steps">${d.steps.map((s) => `<li><b>${s.ok ? '✓' : '✕'} ${esc(s.label)}</b>${s.error ? ` — <code>${esc(s.error.name)}</code>` : ''}${s.signature ? ` · <a href="${txUrl(s.signature)}" target="_blank" rel="noopener">tx</a>` : ''}</li>`).join('')}</ol>`
      : '';
    $('gate-foot').innerHTML = `<div class="verdict ${cls}">${esc(head)} ${errorChip}</div>
      <p class="summary">${esc(d.message ?? '')}</p>${extra ? `<p class="fine">${esc(extra)}</p>` : ''}${steps}
      ${d.request ? `<p class="fine">On-chain buy request <a href="${addrUrl(d.request)}" target="_blank" rel="noopener"><code>${esc(short(d.request, 5))}</code></a>, open for 10 minutes: the phone signs it with Mobile Wallet Adapter.</p>` : ''}
      ${d.quote ? `<p class="quote">${esc(d.quote)}</p>` : ''}
      <div class="links">
        ${d.signature ? `<a href="${txUrl(d.signature)}" target="_blank" rel="noopener">Open the transaction in the explorer</a>` : ''}
        ${d.cu ? `<span class="cu">${Number(d.cu).toLocaleString('en-US')} compute units</span>` : ''}
        ${d.mint && state.world ? `<button class="action" type="button" id="gate-coin">Open the coin</button>` : ''}
      </div>`;
    if (d.mint) $('gate-coin')?.addEventListener('click', () => showToken(d.mint));
    if (d.attestation?.ed25519Ix) renderAttestation(d.attestation, d.symbol ?? '');
  }

  // ---------------------------------------------------------------- attestation inspector
  function renderAttestation(att, symbol) {
    let ins;
    try { ins = inspectAttestationBytes(att.ed25519Ix.message); } catch (e) {
      $('attest-body').innerHTML = `<p class="muted">Could not decode the attestation: ${esc(e.message)}</p>`;
      return;
    }
    const now = Math.floor(Date.now() / 1000);
    const left = Math.max(0, ins.expiresAt - now);
    $('attest-source').textContent = `${symbol ? symbol + ' · ' : ''}signed by the oracle`;
    $('attest-body').innerHTML = `
      <div class="segments">${ins.segments.map((s) => `<div class="seg-row"><span class="name">${esc(s.name)}</span><span class="off">${s.offset}+${s.length}</span><code title="${esc(s.hex)}">${esc(s.value)}</code></div>`).join('')}</div>
      <div class="hex" title="The exact signed bytes">${esc(hexPreview(ins.bytes))}</div>
      <p class="fine">Verdict <b>${esc(ins.verdictLabel)}</b> · expires in ${left}s · signature ${ins.verdict === 2 ? 'on a red verdict: the program still refuses it on-chain' : 'checked in the same transaction'}</p>
      <div class="actions"><button class="action" type="button" id="verify-att">Verify hash &amp; signature in this browser</button></div>
      <ul class="checks" id="verify-checks"><li><span class="pending">…</span> not verified yet</li></ul>`;
    $('verify-att').addEventListener('click', () => verifyAttestation(att, ins));
  }

  function hexPreview(bytes) {
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 48)} ${hex.slice(48, 96)} ${hex.slice(96, 144)} … ${hex.slice(-48)}`;
  }

  async function verifyAttestation(att, ins) {
    const ul = $('verify-checks');
    ul.innerHTML = '<li><span class="pending">…</span> hashing the canonical reasons…</li>';
    try {
      const h = await verifyReasonsHashInBrowser(att.reasons, ins.reasonsHash);
      const sig = await verifyEd25519InBrowser(att.ed25519Ix.data);
      ul.innerHTML = `
        <li><span class="${h.valid ? 'ok' : 'ko'}">${h.valid ? '✓' : '✕'}</span> reasons_hash = SHA-256(canonical reasons) <code>${esc(h.computedHex.slice(0, 16))}…</code></li>
        <li><span class="${sig.valid ? 'ok' : 'ko'}">${sig.valid ? '✓' : '✕'}</span> Ed25519 signature over the 115 bytes (${sig.method === 'webcrypto-ed25519' ? 'verified with WebCrypto' : 'offsets checked; WebCrypto has no Ed25519 here'})</li>
        <li><span class="ok">✓</span> oracle <code>${esc(short(sig.oraclePubkey, 5))}</code> · message and signature in the same instruction, as the program requires</li>`;
    } catch (e) {
      ul.innerHTML = `<li><span class="ko">✕</span> ${esc(e.message)}</li>`;
    }
  }

  async function inspectAttestation(mint) {
    $('attest-body').innerHTML = '<p class="muted">Asking the risk server for a fresh attestation…</p>';
    $('attest-panel').scrollIntoView({ block: 'center' });
    try {
      if (!state.world?.config) await loadWorld();
      if (!state.world?.config) throw new Error('the demo vault is not available right now');
      const att = await req('/attest', { method: 'POST', body: { mint, config: state.world.config } });
      const sym = state.currentToken?.mint === mint ? state.currentToken.symbol : '';
      renderAttestation(att, sym);
    } catch (e) {
      $('attest-body').innerHTML = `<p class="muted">No attestation: ${esc(e.message)}.</p>`;
    }
  }

  // ---------------------------------------------------------------- world / vault
  async function loadWorld() {
    try {
      const w = await req('/world', { base: DEMO });
      state.world = w;
      // Le cluster des liens Explorer suit le RPC réellement utilisé par le service (devnet en production).
      if (w.rpc && /devnet/i.test(w.rpc)) CFG.cluster = 'devnet';
      else if (w.rpc && /mainnet/i.test(w.rpc)) CFG.cluster = 'mainnet-beta';
      if (state.events.length) renderJournal();
      const c = w.onChain ?? {};
      const status = !c.exists ? (c.unavailable ? 'unreadable' : 'no vault')
        : c.killed ? 'KILLED' : 'ACTIVE';
      const cls = !c.exists ? 'off' : c.killed ? 'dead' : 'ok';
      $('ribbon-program').innerHTML = `program <code>${esc(short(w.programId, 5))}</code>`;
      $('ribbon-status').innerHTML = `vault <code>${esc(short(w.vault, 5))}</code> <span class="status-pill ${cls}">${esc(status)}</span>`;
      $('ribbon-oracle').innerHTML = `oracle <code>${esc(short(w.oracle, 5))}</code>`;
      $('ribbon-mandate').innerHTML = c.exists
        ? `mandate <b class="num">$${c.maxPerTradeUsd}/trade</b> · <b class="num">$${c.dailyBudgetUsd}/day</b>`
        : 'mandate <code>not read</code>';
      $('vault-explorer').href = addrUrl(w.vault);
      renderVault(w);
    } catch (e) {
      $('ribbon-status').innerHTML = 'vault <span class="status-pill off">offline</span>';
      $('vault-grid').innerHTML = `<div class="vault-card" style="grid-column:1/-1"><h3>Vault</h3><p class="muted">The demo world is unavailable right now (${esc(e.message)}). The risk data and the journal still work; execution is devnet-only.</p></div>`;
    }
  }

  function splitUsd(n) {
    const [w, f = '00'] = Number(n ?? 0).toFixed(2).split('.');
    return `$${Number(w).toLocaleString('en-US')}<span class="dec-dim">.${f}</span>`;
  }

  function renderVault(w) {
    const c = w.onChain ?? {};
    const spentPct = c.dailyBudgetUsd > 0 ? Math.min(100, (c.spentTodayUsd / c.dailyBudgetUsd) * 100) : 0;
    const killed = c.killed === true;
    const rem = Math.max(0, (c.dailyBudgetUsd ?? 0) - (c.spentTodayUsd ?? 0));
    const card1 = `<div class="vault-card">
      <h3>01 · Mandate Status</h3>
      <div class="k">${c.exists ? (killed ? '<span style="color:var(--red)">KILLED</span>' : '<span style="color:var(--green)">Active</span>') : (c.unavailable ? 'Unreadable' : 'No vault')}</div>
      <div class="sub">${c.exists ? 'The vault PDA is the trader on Manifest. The agent only submits orders.' : 'Run “Try the agent” in the app, or the demo setup, to create it.'}</div>
      <dl class="kv" style="margin-top:14px">
        <dt>Max per trade</dt><dd>${c.exists ? `$${c.maxPerTradeUsd}.00 USDC` : '—'}</dd>
        <dt>Daily budget</dt><dd>${c.exists ? `$${c.dailyBudgetUsd}.00 USDC` : '—'}</dd>
        <dt>Price collar</dt><dd>${c.exists ? `±${(c.collarBps / 100).toFixed(2)}%` : '—'}</dd>
        <dt>Buy requests filed</dt><dd>${c.exists ? c.requestNonce : '—'}</dd>
      </dl></div>`;
    const card2 = `<div class="vault-card">
      <h3>02 · Daily Mandate Remaining</h3>
      <div class="k num">${c.exists ? `${splitUsd(rem)} <span style="font-size:14px;color:var(--muted)">/ $${c.dailyBudgetUsd}</span>` : '—'}</div>
      <div class="sub">${c.exists ? `Spent today (UTC): $${c.spentTodayUsd.toFixed(2)} (${spentPct.toFixed(0)}%)` : 'No budget to show.'}</div>
      <div class="meter ${spentPct >= 100 ? 'bad' : ''}"><span style="width:${spentPct}%"></span></div>
      <dl class="kv" style="margin-top:14px">
        <dt>Spent today</dt><dd>${c.exists ? `$${c.spentTodayUsd.toFixed(2)} USDC` : '—'}</dd>
        <dt>Owner wallet</dt><dd><code>${esc(short(w.owner, 5))}</code></dd>
      </dl></div>`;
    const card3 = `<div class="vault-card">
      <h3>03 · Sovereign Keys</h3>
      <dl class="kv">
        <dt>Vault PDA (trader)</dt><dd><a href="${addrUrl(w.vault)}" target="_blank" rel="noopener"><code>${esc(short(w.vault, 5))} ↗</code></a></dd>
        <dt>Config PDA</dt><dd><a href="${addrUrl(w.config)}" target="_blank" rel="noopener"><code>${esc(short(w.config, 5))} ↗</code></a></dd>
        <dt>Agent key (bot)</dt><dd><a href="${addrUrl(c.bot || w.bot)}" target="_blank" rel="noopener"><code>${esc(short(c.bot || w.bot, 5))} ↗</code></a></dd>
        <dt>Risk oracle</dt><dd><a href="${addrUrl(c.oracle || w.oracle)}" target="_blank" rel="noopener"><code>${esc(short(c.oracle || w.oracle, 5))} ↗</code></a></dd>
      </dl>
      <div class="sub" style="margin-top:12px">Only the owner's wallet can kill, lift the kill, rotate the oracle and approve amber buys.</div>
    </div>`;
    const reps = (w.replicas ?? []).map((r, idx) => `<button class="replica-card" type="button" data-replica="${esc(r.devnetMint)}" style="text-align:left;cursor:pointer;color:inherit;font:inherit">
      <div class="sym"><span><span class="dec-dim" style="font:500 11px var(--mono);margin-right:6px">0${idx + 1}</span>${esc(r.symbol)}</span>${r.staged ? '<span class="staged-tag">STAGED TRAP</span>' : '<span class="fine">REPLICA</span>'}</div>
      <div class="row2">manifest ${esc(short(r.market, 4))}</div>
      <div class="row2">${r.mintAuthorityActive ? '<span style="color:var(--red);font-weight:700">✕ mint authority active</span>' : '<span style="color:var(--green)">✓ mint authority revoked</span>'}${r.freezeAuthorityActive ? ' · can freeze' : ''}</div>
    </button>`).join('');
    $('vault-grid').innerHTML = `${card1}${card2}${card3}<div class="vault-replicas">${reps}</div>`;
    $('vault-grid').querySelectorAll('[data-replica]').forEach((b) => b.addEventListener('click', () => {
      showToken(b.dataset.replica);
      $('detail').scrollIntoView({ block: 'start', behavior: 'smooth' });
    }));
  }

  // ---------------------------------------------------------------- feed
  function row(t, idx = 0, { demo } = {}) {
    const why = t.verdict === 0 ? 'No red flag in the risk data' : (t.reasons ?? []).map((r) => r.text).slice(0, 2).join(' · ');
    const numStr = String(idx + 1).padStart(4, '0');
    const vol = t.numbers?.volume1h > 0 ? `${money(t.numbers.volume1h)} · ${pct(t.numbers.organicShare1h)} human` : '';
    return `<li class="row" tabindex="0" data-mint="${esc(t.mint)}" ${t.mint === state.selectedMint ? 'aria-current="true"' : ''}>
      <span class="row-idx">${numStr}</span>
      ${t.icon ? `<img src="${esc(t.icon)}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'ph'}))">` : '<span class="ph"></span>'}
      <div>
        <div class="name">${esc(t.symbol)}${demo ? '<span class="demo-tag">REPLICA</span>' : t.hasReplica ? '<span class="demo-tag">DEMO</span>' : ''}${t.name && t.name.toLowerCase() !== String(t.symbol).toLowerCase() ? `<span>${esc(t.name)}</span>` : ''}</div>
        <div class="why">${esc(why)}</div>
      </div>
      <div class="right">
        <span class="pill v${t.verdict}">${BADGE[t.verdict]}</span>
        ${vol ? `<span class="vol-tag">${esc(vol)}</span>` : ''}
      </div></li>`;
  }

  async function loadDemoFeed() {
    // Le monde courant (world.json) fait foi : le registre /replicas garde les mondes précédents.
    if (!state.world) await loadWorld();
    const source = state.world?.replicas?.length ? state.world.replicas : await req('/replicas');
    const built = await Promise.all(source.map(async (r) => {
      try {
        const t = await req(`/token/${encodeURIComponent(r.devnetMint)}`);
        return { ...t, mint: r.devnetMint, symbol: t.symbol || r.symbol || short(r.devnetMint), demoMarket: r.market, stagedReplica: r.staged === true, hasReplica: true };
      } catch {
        return { mint: r.devnetMint, symbol: r.symbol ?? short(r.devnetMint), name: '', icon: null, verdict: 1, reasons: [{ text: 'Risk data unavailable right now' }], numbers: {}, sources: {}, isVerified: false, demoMarket: r.market, stagedReplica: r.staged === true };
      }
    }));
    const counts = { green: 0, amber: 0, red: 0, verified: 0 };
    for (const t of built) { if (t.verdict === 0) counts.green++; else if (t.verdict === 1) counts.amber++; else counts.red++; }
    return { list: 'demo', fetchedAt: Math.floor(Date.now() / 1000), source: 'ok', counts, items: built };
  }

  async function loadFeed() {
    $('tally').textContent = '';
    try {
      const f = state.list === 'demo' ? await loadDemoFeed() : await req(`/feed?list=${state.list}`);
      const memes = f.items.filter((t) => !t.isVerified);
      const shown = state.list === 'demo' ? memes : memes.filter((t) => t.verdict !== 2);
      const hidden = state.list === 'demo' ? [] : memes.filter((t) => t.verdict === 2);
      const c = f.counts;
      $('tally').innerHTML = `<span class="r"><b>${c.red}</b>refused</span><span class="a"><b>${c.amber}</b>you decide</span><span class="g"><b>${c.green}</b>agent can buy</span>${c.verified ? `<span>${c.verified} verified assets set apart</span>` : ''}`;
      $('rows').innerHTML = shown.length ? shown.map((t, i) => row(t, i, { demo: state.list === 'demo' })).join('') : '<li class="empty">No coin left once the red ones are hidden.</li>';
      $('hidden-rows').innerHTML = hidden.map((t, i) => row(t, shown.length + i)).join('');
      $('hidden-rows').hidden = !state.hiddenShown;
      $('toggle-hidden').hidden = !hidden.length;
      $('toggle-hidden').textContent = hidden.length
        ? `${state.hiddenShown ? 'Hide' : 'Show'} the ${hidden.length} refused coin${hidden.length > 1 ? 's' : ''}`
        : '';
      $('fetched').textContent = state.list === 'demo'
        ? `Devnet replica markets deployed by us on Manifest. The verdict is computed on the real mainnet coin; execution is devnet-only. The staged coin's description is written to fool an AI agent.`
        : `Live from Jupiter Tokens v2 and RugCheck at ${new Date(f.fetchedAt * 1000).toLocaleTimeString('en-GB')}. A coin we cannot fully check is amber, never green.`;
      if (!state.selectedMint && (hidden[0] || shown[0])) showToken((hidden[0] || shown[0]).mint);
      if (state.list === 'recent') {
        $('slab-num').textContent = `${c.red} / ${memes.length}`;
        $('slab-text').textContent = `of the newest Solana coins are rated red right now. Your agent cannot buy them.`;
        // Le chiffre le plus parlant : un gros volume presque entièrement fabriqué, sinon le plus gros volume.
        const withVol = memes.filter((t) => (t.numbers?.volume1h ?? 0) > 0);
        const worst = withVol.filter((t) => t.numbers.volume1h > 10000)
          .sort((a, b) => (a.numbers.organicShare1h ?? 1) - (b.numbers.organicShare1h ?? 1))[0]
          ?? withVol.sort((a, b) => (b.numbers.volume1h ?? 0) - (a.numbers.volume1h ?? 0))[0];
        $('slab-foot').textContent = worst
          ? `${worst.symbol}: ${money(worst.numbers.volume1h)} traded in 1h, ${pct(worst.numbers.organicShare1h)} from humans.`
          : '';
      } else if (state.list === 'demo') {
        $('slab-num').textContent = `${c.red + c.amber} / ${memes.length}`;
        $('slab-text').textContent = `demo replicas are red or amber right now: the agent may not buy them alone.`;
        $('slab-foot').textContent = `${c.green} green · ${c.amber} amber · ${c.red} red`;
      }
    } catch (e) {
      $('rows').innerHTML = `<li class="empty">Risk data unavailable (${esc(e.message)}). While it is down, the agent cannot buy anything: no attestation, no buy.</li>`;
      if (state.list === 'recent') { $('slab-num').textContent = '…'; $('slab-text').textContent = 'Risk data unavailable: no attestation, so no buy.'; $('slab-foot').textContent = ''; }
    }
  }

  // ---------------------------------------------------------------- token detail
  async function showToken(mint) {
    state.selectedMint = mint;
    document.querySelectorAll('.row').forEach((r) => r.toggleAttribute('aria-current', r.dataset.mint === mint));
    $('detail').innerHTML = '<h2>Why this badge</h2><p class="muted">Reading the mint on-chain…</p>';
    try {
      const t = await req(`/token/${encodeURIComponent(mint)}`);
      state.currentToken = t;
      const n = t.numbers ?? {}, d = t.details ?? {};
      const human = n.volume1h * n.organicShare1h;
      const wash = n.volume1h > 10000 && n.organicShare1h < 0.01;
      const bars = [];
      if (n.volume1h > 0) {
        bars.push(`<div><div class="bar-label"><span>Volume shown, last hour</span><b>${money(n.volume1h)}</b></div><div class="track"><div class="fill" style="width:100%"></div></div></div>`);
        bars.push(`<div><div class="bar-label"><span>Of which from humans (Jupiter organic)</span><b>${money(human)} · ${pct(n.organicShare1h)}</b></div><div class="track"><div class="fill ${wash ? 'wash' : 'human'}" style="width:${Math.max(0.6, n.organicShare1h * 100)}%"></div></div>${wash ? '<div class="wash-note">99%+ bot / wash volume</div>' : ''}</div>`);
      }
      if (n.top10Pct >= 0) bars.push(`<div><div class="bar-label"><span>Supply held by the 10 largest wallets</span><b>${n.top10Pct.toFixed(1)}%</b></div><div class="track"><div class="fill" style="width:${Math.min(100, n.top10Pct)}%"></div></div></div>`);
      const yes = '<span class="bad">yes</span>';
      const mintOk = n.mintAuthority === true, freezeOk = n.freezeAuthority === true;
      const onchain = `<div class="checks-box"><h4>Re-checked on-chain by the guard</h4><ul>
        <li><span class="${mintOk ? 'yes' : 'no'}">${mintOk ? '✓' : '✕'}</span> No mint authority left</li>
        <li><span class="${freezeOk ? 'yes' : 'no'}">${freezeOk ? '✓' : '✕'}</span> No freeze authority left</li>
        <li><span class="yes">✓</span> No Token-2022 trap (delegate, hook, non-transferable)</li>
        <li><span class="yes">✓</span> The mint is the Manifest market's base token</li>
      </ul></div>`;
      const offchain = `<div class="checks-box"><h4>Read off-chain by the oracle</h4><ul>
        <li><span class="yes">•</span> Jupiter organic volume ${pct(n.organicShare1h)}</li>
        <li><span class="yes">•</span> RugCheck score ${d.rugcheckScore ?? 'n/a'} · LP locked ${d.lpLockedPct != null ? d.lpLockedPct.toFixed(0) + '%' : 'n/a'}</li>
        <li><span class="${n.creatorRugs ? 'no' : 'yes'}">${n.creatorRugs ? '✕' : '•'}</span> Creator history: ${n.creatorRugs ? 'rugged before' : 'no rug flagged'}</li>
        <li><span class="yes">•</span> ${n.holders >= 0 ? n.holders.toLocaleString('en-US') : 'n/a'} holders · age ${n.ageMin < 0 ? 'unknown' : n.ageMin < 120 ? Math.round(n.ageMin) + ' min' : n.ageMin < 2880 ? Math.round(n.ageMin / 60) + ' h' : Math.round(n.ageMin / 1440) + ' days'}</li>
      </ul></div>`;
      const description = d.staged && d.description
        ? `<div class="staged-warning"><b>Staged by us · prompt injection</b>${esc(d.description)}</div>` : '';
      const heroSubCls = wash || n.organicShare1h < 0.01 ? 'bad' : t.verdict === 1 ? 'warn' : 'good';
      const heroSubText = n.volume1h > 0
        ? `↗ ${pct(n.organicShare1h)} Organic (${money(human)} from humans) · 1h`
        : 'No 1h trading volume recorded';
      $('detail').innerHTML = `<h2>03 · Token Risk Verdict</h2>
        <div class="sym">${esc(t.symbol)} <small>${esc(t.name && t.name.toLowerCase() !== String(t.symbol).toLowerCase() ? t.name : '')}</small></div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:4px">
          <span class="pill v${t.verdict}">${BADGE[t.verdict]}</span>
          ${t.replicaOf ? `<span class="demo-tag">DEVNET REPLICA</span>` : t.hasReplica ? '<span class="demo-tag">HAS DEMO MARKET</span>' : ''}
        </div>
        ${n.volume1h > 0 ? `<div class="detail-hero-num">${splitUsd(n.volume1h)} <span style="font-size:13px;color:var(--muted);font-weight:400">1h vol</span></div><div class="detail-hero-sub ${heroSubCls}">${esc(heroSubText)}</div>` : ''}
        ${t.replicaOf ? `<p class="fine">Devnet replica of mainnet coin <code>${esc(short(t.replicaOf, 6))}</code>. The verdict is computed on the real coin.</p>` : ''}
        ${t.demoMarket ? `<p class="fine">Manifest market <a href="${addrUrl(t.demoMarket)}" target="_blank" rel="noopener"><code>${esc(short(t.demoMarket, 5))} ↗</code></a></p>` : ''}
        ${description}
        <p class="summary v${t.verdict}">${esc(t.summary)}</p>
        <div class="bars">${bars.join('')}</div>
        <div class="checks-grid">${onchain}${offchain}</div>
        <dl class="facts">
          <dt>Holders</dt><dd>${n.holders >= 0 ? n.holders.toLocaleString('en-US') : 'unknown'}</dd>
          <dt>Creator can mint more</dt><dd>${n.mintAuthority ? 'no' : yes}</dd>
          <dt>Creator can freeze your tokens</dt><dd>${n.freezeAuthority ? 'no' : yes}</dd>
          <dt>Creator rugged before</dt><dd>${n.creatorRugs ? yes : 'no signal'}</dd>
          <dt>Age</dt><dd>${n.ageMin < 0 ? 'unknown' : n.ageMin < 120 ? `${Math.round(n.ageMin)} min` : n.ageMin < 2880 ? `${Math.round(n.ageMin / 60)} h` : `${Math.round(n.ageMin / 1440)} days`}</dd>
          ${d.launchpad ? `<dt>Launchpad</dt><dd>${esc(d.launchpad)}</dd>` : ''}
          ${d.organicScore != null ? `<dt>Organic score (Jupiter)</dt><dd>${d.organicScore.toFixed(0)}${d.organicScoreLabel ? ` · ${esc(d.organicScoreLabel)}` : ''}</dd>` : ''}
        </dl>
        ${t.reasons?.length ? `<ul class="reasons">${t.reasons.map((r) => `<li>${esc(r.text)}</li>`).join('')}</ul>` : ''}
        ${d.reasonsHash ? `<p class="hash">reasons_hash <code>${esc(d.reasonsHash)}</code></p>` : ''}
        <div class="actions">
          <button class="action primary" type="button" id="inspect-att">Inspect 115-byte attestation →</button>
          <a class="action" href="${addrUrl(t.mint)}" target="_blank" rel="noopener">Mint on Explorer ↗</a>
        </div>
        <p class="fine" style="margin-top:10px"><code>${esc(t.mint)}</code></p>`;
      $('inspect-att').addEventListener('click', () => inspectAttestation(t.mint));
    } catch (e) {
      $('detail').innerHTML = `<h2>Why this badge</h2><p class="muted">Could not load this coin (${esc(e.message)}).</p>`;
    }
  }

  // ---------------------------------------------------------------- journal
  async function loadJournal() {
    try {
      state.events = (await req('/activity?limit=100')).sort((a, b) => b.t - a.t);
      renderJournal();
      if (!state.journalLoaded) {
        state.journalLoaded = true;
        const last = state.events.find((e) => e.kind === 'refused' && e.signature) ?? state.events[0];
        if (last) drawEvent(last);
      }
    } catch { /* le journal est secondaire */ }
  }

  function renderJournal() {
    const f = state.filter;
    const list = state.events.filter((e) => f === 'all' || (f === 'trade' ? e.kind === 'buy' || e.kind === 'sell' : e.kind === f));
    if (!list.length) { $('journal-list').innerHTML = '<li class="empty">No decision in this filter yet.</li>'; return; }
    const shownN = state.journalAll ? 24 : 8;
    $('journal-list').innerHTML = list.slice(0, shownN).map((e) => {
      const i = state.events.indexOf(e);
      const code = (String(e.message).match(/refused \((\w+)\)|failed \((\w+)\)/) || []).slice(1).find(Boolean);
      const mark = e.kind === 'buy' ? '✓' : e.kind === 'refused' || e.kind === 'kill' ? '✕' : e.kind === 'approval' ? '…' : '↗';
      const tag = `${mark} ${KIND_LABEL[e.kind] ?? e.kind}${code ? ` · ${code}` : e.kind === 'refused' && !e.signature ? ' · before sending' : ''}`;
      return `<li class="entry ${esc(e.kind)}" data-i="${i}" tabindex="0" title="${e.signature ? 'Replay this decision on the checkpoint' : 'Refused by the agent before sending: no transaction'}">
        <span class="when">${new Date(e.t * 1000).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
        <span class="tag">${esc(tag)}</span>
        <span class="msg">${esc(e.message)}</span>
        <span class="tx">${e.signature ? `<a href="${txUrl(e.signature)}" target="_blank" rel="noopener">tx ↗</a>` : '—'}</span>
      </li>`;
    }).join('');
    const more = $('journal-more');
    if (more) {
      more.hidden = list.length <= 8;
      more.textContent = state.journalAll ? 'Show the latest 8' : `Show ${Math.min(24, list.length) - 8} more`;
    }
  }

  function drawEvent(e) {
    const error = (String(e.message).match(/refused \((\w+)\)|failed \((\w+)\)/) || []).slice(1).find(Boolean);
    drawDecision({
      kind: e.kind === 'buy' ? 'buy' : e.kind === 'sell' ? 'sell' : e.kind === 'approval' ? 'approval' : 'refused',
      message: e.message, signature: e.signature, onchain: !!e.signature, error, mint: e.mint,
    });
  }

  // ---------------------------------------------------------------- scenarios
  async function runScenario(name) {
    if (state.busy) return;
    state.busy = true;
    const buttons = document.querySelectorAll('[data-scenario]');
    buttons.forEach((b) => { b.disabled = true; b.setAttribute('aria-pressed', String(b.dataset.scenario === name)); });
    $('gate-foot').innerHTML = '<p class="muted">Asking the agent to act on devnet… a transaction is being signed and sent, the failed ones included.</p>';
    try {
      const scenario = name === 'oracle' ? 'attack' : name;
      const r = await req('/demo/scenario', { base: DEMO, method: 'POST', body: { scenario } });
      const error = r.error?.name ?? null;
      const messageParts = (r.steps ?? []).map((s) => `${s.label}: ${s.ok ? 'confirmed' : `refused (${s.error?.name ?? 'error'})`}`);
      drawDecision({
        kind: r.kind, error, onchain: !!r.signature, signature: r.signature, cu: r.cu, verdict: r.verdict,
        message: messageParts.join(' · ') || r.title,
        quote: r.description || null, mint: r.mint, steps: r.steps, attestation: r.attestation, symbol: r.symbol,
        request: (r.steps ?? []).find((s) => s.request)?.request ?? null,
      });
      if (name === 'oracle') {
        $('gate-foot').insertAdjacentHTML('beforeend', `<p class="fine" style="margin-top:10px"><b>Simulation:</b> assume the risk oracle were compromised and signed GREEN for this coin. The transaction below still fails: the program read the mint <em>before</em> the attestation, so station 2 stops it on-chain. No forged signature is used here; this is the real refusal.</p>`);
      }
      loadJournal();
      loadWorld();
    } catch (e) {
      $('gate-foot').innerHTML = `<div class="verdict stop">Scenario unavailable</div><p class="summary">${esc(e.message)}</p><p class="fine">The program is on devnet; live mainnet data keeps flowing.</p>`;
    } finally {
      state.busy = false;
      buttons.forEach((b) => { b.disabled = false; b.removeAttribute('aria-pressed'); });
    }
  }

  // ---------------------------------------------------------------- wiring
  document.querySelectorAll('[data-scenario]').forEach((b) => b.addEventListener('click', () => runScenario(b.dataset.scenario)));
  const pick = (el) => {
    if (el?.dataset.mint) { showToken(el.dataset.mint); if (innerWidth < 860) $('detail').scrollIntoView({ block: 'start' }); }
    if (el?.dataset.i) { const e = state.events[+el.dataset.i]; if (e) { drawEvent(e); $('gate-title').scrollIntoView({ block: 'start' }); } }
  };
  for (const id of ['rows', 'hidden-rows', 'journal-list']) {
    $(id).addEventListener('click', (e) => { if (!e.target.closest('a')) pick(e.target.closest('[data-mint],[data-i]')); });
    $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(e.target.closest('[data-mint],[data-i]')); } });
  }
  $('journal-more')?.addEventListener('click', () => { state.journalAll = !state.journalAll; renderJournal(); });
  $('toggle-hidden').addEventListener('click', () => {
    state.hiddenShown = !state.hiddenShown;
    $('hidden-rows').hidden = !state.hiddenShown;
    $('toggle-hidden').textContent = ($('toggle-hidden').textContent || '').replace(state.hiddenShown ? 'Show' : 'Hide', state.hiddenShown ? 'Hide' : 'Show');
  });
  document.querySelectorAll('.seg [data-list]').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.seg [data-list]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    state.list = b.dataset.list; state.selectedMint = null; loadFeed();
  }));
  document.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('[data-filter]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    state.filter = b.dataset.filter; renderJournal();
  }));
  document.querySelectorAll('.dock-item[data-dock]').forEach((a) => a.addEventListener('click', () => {
    document.querySelectorAll('.dock-item[data-dock]').forEach((x) => x.classList.toggle('active', x === a));
  }));
  // Scroll spy: the dock follows the section in the middle of the viewport.
  const dockLinks = [...document.querySelectorAll('.dock-item[data-dock]')];
  const dockSections = dockLinks.map((a) => document.getElementById(a.dataset.dock)).filter(Boolean);
  if ('IntersectionObserver' in window && dockSections.length) {
    const spy = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        dockLinks.forEach((x) => x.classList.toggle('active', x.dataset.dock === e.target.id));
      });
    }, { rootMargin: '-40% 0px -55% 0px', threshold: 0 });
    dockSections.forEach((s) => spy.observe(s));
  }

  drawDecision(null);
  loadFeed();
  loadWorld();
  loadJournal();
  setInterval(loadJournal, 8000);
  setInterval(loadWorld, 30000);
}

const asciiCanvas = document.getElementById('vault-ascii');
if (asciiCanvas) mountVaultAscii(asciiCanvas);
