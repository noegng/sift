# Sift risk server (couloir L2)

Verdict de risque (Jupiter Tokens v2 + RugCheck + RPC) et attestation Ed25519 v1
(`packages/contracts/ATTESTATION.md`, gelé). Node 24, aucune dépendance npm.

```sh
cd services/risk
npm test                       # = node --test test/*.test.ts  (`node --test test/` ne marche pas : Node prend le dossier pour un module)
node src/index.ts              # serveur sans clé : /attest répond 503
ORACLE_KEYPAIR=~/.sift/oracle.json node src/index.ts
ORACLE_KEYPAIR=~/.sift/oracle.json node src/cli/attest.ts <mint> <configPda>   # une attestation, sans serveur
```

## Variables d'environnement
| Variable | Défaut | Rôle |
|---|---|---|
| `PORT` | `8787` | port HTTP |
| `ORACLE_KEYPAIR` | (aucune) | chemin d'un fichier keypair Solana (tableau JSON de 64 octets). **Jamais dans le dépôt.** Sans elle, `/attest` → 503 |
| `RPC_MAINNET` | `https://api.mainnet-beta.solana.com` | compte des vrais mints |
| `RPC_DEVNET` | `https://api.devnet.solana.com` | compte des répliques |
| `REPLICAS_FILE` | `~/.sift/replicas.json` | registre `devnetMint → realMint` (`[{devnetMint, realMint, createdAt}]` ou `{"<devnet>": "<real>"}`), relu à chaque modification |
| `ACTIVITY_FILE` | `~/.sift/activity.jsonl` | journal |
| `ACTIVITY_TOKEN` | (aucun) | si renseigné, `POST /activity` exige `Authorization: Bearer <token>` |
| `QUOTE_DECIMALS` | `6` | décimales du « USDC » de devnet (prix Manifest) |
| `CACHE_TTL_S` | `45` (borné à 30-60) | cache mémoire par mint et par liste |
| `ATTEST_TTL_S` | `120` (max 120) | durée de validité d'une attestation |
| `HTTP_TIMEOUT_MS` | `6000` | délai par appel d'API |
| `RUGCHECK_PER_SECOND` | `8` | limiteur RugCheck (l'API sans clé annonce 15 ; 429 en rafale sans limiteur) |

## Endpoints (CORS ouvert)
- `GET /health` → `{ok, oracle: <clé publique base58 | null>, version, time}`
- `GET /feed?list=trending1h|trending5m|recent` → `{list, fetchedAt, source, counts: {green, amber, red, hidden, verified}, items: FeedItem[]}`.
  Les actifs vérifiés par Jupiter (`isVerified`) sont comptés à part (onglet vérifié) ; `hidden` = rouges repliés. 502 si la liste Jupiter est indisponible.
- `GET /token/:mint` → `FeedItem` + `details` + `summary` (phrase du verdict). Pour une réplique : `mint` = devnet, `replicaOf` = coin réel.
  `details` porte aussi `reasonsHash` (SHA-256 hex du JSON canonique des raisons), `canonicalReasonsJson`, et pour une réplique `market`, `description`, `staged`.
- `GET /replicas` → registre des répliques ; `symbol`, `market`, `description`, `staged` sont conservés quand `replicas.json` les contient.
- `POST /attest {mint, config, priceMantissa?, priceExponent?}` → `AttestationResponse` (verdict + `expiresAt` + `ed25519Ix` complète en base64, à placer juste avant `guard.buy`).
  Prix par défaut : prix Jupiter du coin réel → `priceToManifest(usd, baseDecimals, QUOTE_DECIMALS)` (atomes de quote par atome de base, 6 chiffres significatifs).
  **L'ordre doit reprendre le même exposant** (le programme refuse sinon : `BadExponent`). Les verdicts rouges sont aussi signés : c'est le programme qui refuse.
  422 si aucun prix n'est connu et qu'il n'est pas fourni.
- `GET /activity?limit=100` (plus récents d'abord) / `POST /activity` (`JournalEvent`, validé, 201).

## Règles du verdict
Port de `spikes/risk-feed/verdict.py` (mêmes seuils ; mêmes comptes sur l'instantané du 27/11 19:58 :
derniers lancements 12 rouges / 18 ambres / 0 vert ; tendance 1 h 38 vérifiés / 3 / 2 / 7).
Codes : `MINT_AUTHORITY_ACTIVE FREEZE_AUTHORITY_ACTIVE PERMANENT_CONTROL CREATOR_RUGGED LP_UNLOCKED SINGLE_HOLDER
TOP10_CONCENTRATION HIGH_OWNERSHIP ORGANIC_SHARE_LOW` (rouges) ; `ORGANIC_SCORE_LOW NEW_LAUNCH FEW_HOLDERS LOW_LIQUIDITY
HOLDER_CONCENTRATION HOLDER_CORRELATION COPYCAT DATA_MISSING VERIFIED_ASSET` (ambres).

Écarts assumés par rapport à `verdict.py` :
1. **Échec fermé** : Jupiter, RugCheck ou RPC en erreur, token inconnu, réponse RugCheck sans `risks` → `DATA_MISSING` (ambre). verdict.py traitait un rapport absent comme « aucun risque ».
2. **Droits lus sur la chaîne** : `/token` et `/attest` lisent le mint par RPC ; droit de création, de gel ou délégué permanent actif → rouge. Dans `/feed` (pas de RPC par coin), l'audit Jupiter sert de repli (`mintAuthorityDisabled` absent = droit actif). Sans effet sur les comptes de l'instantané.
3. **Actif vérifié** = ambre + `VERIFIED_ASSET` (verdict.py : « ASSET », hors échelle). L'agent ne l'achète pas seul.
4. **Réplique** : verdict du coin réel, plus les droits de la réplique lus sur devnet (`Devnet replica: …`, rouge s'ils sont actifs).
5. Textes en anglais reformulés (le texte est haché dans `reasons_hash`) ; `value` = nombre ou booléen.

`numbers.mintAuthority` / `freezeAuthority` : **true = révoqué** (sémantique de `types.ts`, champ Jupiter `…Disabled`).
