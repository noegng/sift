// Bac à sable devnet : le navigateur (ou l'app sans wallet) génère une clé propre au visiteur, le serveur lui vire
// 0,05 SOL de devnet pour qu'il crée SON coffre et signe lui-même Approve / Reject / Kill / Unkill.
// Le serveur ne détient aucune clé de propriétaire ; les plafonds protègent le funder (plancher 0,3 SOL).
// Logique pure : les accès RPC et le transfert sont injectés, ce qui permet de tester sans réseau.

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

const reply = (status, body) => ({ status, body });

function dayKey(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

export function createSandboxFunder({
  parseAddress,
  getBalanceLamports,
  getFunderLamports,
  transferLamports,
  explorer = (signature) => `https://explorer.solana.com/tx/${signature}?cluster=devnet`,
  now = () => Date.now(),
  amountLamports = 50_000_000, // 0,05 SOL
  alreadyFundedLamports = 20_000_000, // au-delà : le compte a déjà été financé (409)
  funderFloorLamports = 300_000_000, // 0,3 SOL : garde de quoi servir « Try the agent »
  perIpPerHour = 3,
  perDay = 100,
} = {}) {
  if (typeof parseAddress !== 'function') throw new TypeError('createSandboxFunder: parseAddress is required');
  if (typeof getBalanceLamports !== 'function') throw new TypeError('createSandboxFunder: getBalanceLamports is required');
  if (typeof getFunderLamports !== 'function')
    throw new TypeError('createSandboxFunder: getFunderLamports is required');
  if (typeof transferLamports !== 'function') throw new TypeError('createSandboxFunder: transferLamports is required');

  const byAddress = new Map(); // adresse → horodatage du financement
  const byIp = new Map(); // ip → horodatages (1 h glissante)
  let day = { key: dayKey(now()), count: 0 };

  function hitsFor(ip, at) {
    const kept = (byIp.get(ip) ?? []).filter((t) => at - t < HOUR_MS);
    if (kept.length) byIp.set(ip, kept);
    else byIp.delete(ip);
    return kept;
  }

  function rollDay(at) {
    const key = dayKey(at);
    if (day.key !== key) day = { key, count: 0 };
  }

  /**
   * @param {{ owner: string, ip?: string }} request
   * @returns {Promise<{ status: number, body: object }>}
   */
  async function fund({ owner, ip = 'unknown' } = {}) {
    if (typeof owner !== 'string' || !owner.trim()) {
      return reply(400, { error: 'owner is required (base58 public key)' });
    }
    let address;
    try {
      address = String(parseAddress(owner.trim()));
    } catch {
      return reply(400, { error: 'owner is not a valid public key' });
    }

    if (byAddress.has(address)) {
      return reply(429, {
        error: 'this sandbox address is already funded: use it, or reset the sandbox for a new one',
      });
    }

    let balance;
    try {
      balance = await getBalanceLamports(address);
    } catch {
      // Échec fermé : sans lecture de solde, on ne finance pas (on ne veut pas doubler un envoi).
      return reply(503, { error: 'devnet RPC unreachable, retry in a moment' });
    }
    if (balance > alreadyFundedLamports) {
      return reply(409, { error: 'this address already holds SOL on devnet: no sandbox funding needed' });
    }

    let funderBalance;
    try {
      funderBalance = await getFunderLamports();
    } catch {
      return reply(503, { error: 'devnet RPC unreachable, retry in a moment' });
    }
    if (funderBalance < funderFloorLamports) {
      return reply(503, { error: 'sandbox funding is temporarily exhausted, retry later' });
    }

    const at = now();
    rollDay(at);
    if (day.count >= perDay) {
      return reply(429, { error: 'the daily sandbox funding cap is reached, retry tomorrow (UTC)' });
    }
    const ipHits = hitsFor(ip, at);
    if (ipHits.length >= perIpPerHour) {
      const retryMin = Math.max(1, Math.ceil((ipHits[0] + HOUR_MS - at) / 60_000));
      return reply(429, { error: `too many sandbox vaults from this network, retry in ${retryMin} min` });
    }

    let signature;
    try {
      signature = await transferLamports(address, amountLamports);
    } catch (e) {
      return reply(502, { error: `sandbox transfer failed: ${String(e?.message ?? e).slice(0, 200)}` });
    }
    if (!signature) return reply(502, { error: 'sandbox transfer failed: no signature' });

    byAddress.set(address, at);
    ipHits.push(at);
    byIp.set(ip, ipHits);
    day.count += 1;

    return reply(200, { signature, lamports: amountLamports, explorer: explorer(signature) });
  }

  /** Compteurs en mémoire (remis à zéro à chaque redéploiement) — utile aux tests et au diagnostic. */
  function stats() {
    return { addresses: byAddress.size, day: { ...day }, ips: byIp.size, amountLamports, funderFloorLamports };
  }

  return { fund, stats };
}

export const SANDBOX_DAY_MS = DAY_MS;
