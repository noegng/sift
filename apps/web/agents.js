// Page « agents » : les cinq rôles avec leurs chiffres réels (journal, flux, chaîne) et tous les coffres Sift sur devnet.
const CFG = window.SIFT_CONFIG ?? {};
const API = CFG.riskApi ?? '';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const short = (k) => `${String(k).slice(0, 4)}…${String(k).slice(-4)}`;
const addr = (k) => `https://explorer.solana.com/address/${k}?cluster=devnet`;
const usd = (v) => `$${v >= 100 ? Math.round(v) : v.toFixed(v % 1 ? 2 : 0)}`;
const get = async (path) => { const r = await fetch(`${API}${path}`); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };

let health = null;

async function loadVaults() {
  try {
    const { vaults, fetchedAt } = await get('/vaults');
    const budget = vaults.reduce((s, v) => s + v.dailyBudget, 0);
    const spent = vaults.reduce((s, v) => s + v.spentToday, 0);
    const killed = vaults.filter((v) => v.killed).length;
    $('s-vaults').textContent = String(vaults.length);
    $('s-budget').textContent = usd(budget);
    $('s-spent').textContent = usd(spent);
    $('s-spent-s').textContent = budget ? `${((spent / budget) * 100).toFixed(1)} % of the budgets, never more` : 'inside the mandates';
    $('s-killed').textContent = String(killed);
    $('s-killed').classList.toggle('accent', killed > 0);
    $('m-owner').textContent = `${vaults.length} vaults · ${killed} killed`;
    const bot = health?.bot, oracle = health?.oracle;
    $('vault-rows').innerHTML = vaults.map((v, i) => {
      const pct = v.dailyBudget ? Math.min(100, (v.spentToday / v.dailyBudget) * 100) : 0;
      return `<tr>
        <td class="mono muted">${String(i + 1).padStart(2, '0')}</td>
        <td class="mono"><a href="${addr(v.owner)}" target="_blank" rel="noopener">${esc(short(v.owner))}</a></td>
        <td>${v.bot === bot ? '<span class="who-tag">demo agent</span>' : `<span class="mono muted">${esc(short(v.bot))}</span>`}</td>
        <td>${v.oracle === oracle ? '<span class="who-tag">sift oracle</span>' : `<span class="mono muted">${esc(short(v.oracle))}</span>`}</td>
        <td class="mono">${v.maxPerTrade === null ? '—' : usd(v.maxPerTrade)}/trade · ${usd(v.dailyBudget)}/day</td>
        <td><span class="spent"><span class="spent-bar"><i style="width:${pct.toFixed(1)}%"></i></span><span class="mono">${usd(v.spentToday)}</span></span></td>
        <td class="mono">${v.requests}</td>
        <td>${v.killed ? '<span class="refusal">✕ killed</span>' : '<span class="passed">✓ active</span>'}</td>
      </tr>`;
    }).join('');
    $('vaults-note').textContent = `read ${new Date(fetchedAt * 1000).toLocaleTimeString('en-GB')}`;
  } catch (e) {
    $('vault-rows').innerHTML = `<tr><td colspan="8" class="muted">Could not read the chain (${esc(e.message)}).</td></tr>`;
    for (const id of ['s-vaults', 's-budget', 's-spent', 's-killed']) $(id).textContent = '—';
  }
}

async function loadJournal() {
  try {
    const ev = await get('/activity?limit=100');
    const n = (k) => ev.filter((e) => e.kind === k).length;
    const onchain = ev.filter((e) => e.kind === 'refused' && e.signature).length;
    $('m-agent').textContent = `${n('buy')} buys · ${n('approval')} asks · ${n('refused')} refused`;
    $('m-program').textContent = `${onchain} refusals on devnet`;
    const coin = ev.filter((e) => e.kind === 'refused' && e.signature && /LMAO/.test(e.message)).length;
    const coinBought = ev.filter((e) => e.kind === 'buy' && /\bLMAO\b/.test(e.message)).length;
    $('m-coin').textContent = `refused ${coin} times · bought ${coinBought}`;
  } catch { for (const id of ['m-agent', 'm-program', 'm-coin']) $(id).textContent = '—'; }
}

async function loadOracle() {
  try {
    const f = await get('/feed?list=recent');
    const c = f.counts;
    $('m-oracle').textContent = `now: ${c.red} red · ${c.amber} amber · ${c.green} green`;
  } catch { $('m-oracle').textContent = '—'; }
}

try { health = await get('/health'); } catch { /* les étiquettes resteront des clés courtes */ }
loadVaults();
loadJournal();
loadOracle();
