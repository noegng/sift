# Runbook — refresh the demo before recording

Verdicts change within minutes. Before each recording, rebuild the devnet replicas from the coins of the moment.

```bash
# 1. pick one green, one amber, two red real memecoins (live risk server)
cd services/agent
RISK_API=<risk server URL> node src/pick.mjs            # writes world.config.picked.json

# 2. create their devnet replicas, market maker and vault funding (devnet payer key, outside the repo)
RPC=https://api.devnet.solana.com RUN_DIR=../../.run/devnet \
PAYER_KEYPAIR=<path to devnet payer> ORACLE_PUBKEY=<oracle public key> \
node src/world.mjs world.config.picked.json             # ~0.05 SOL of devnet

# 3. publish the new world to the live service (public addresses only)
cp ../../.run/devnet/world.json ../../.run/devnet/replicas.json ../../deploy/devnet/
git commit -am "demo world refreshed" && git push       # Railway redeploys

# 4. rehearse: scripted agent, then Claude agent
RPC=https://api.devnet.solana.com RUN_DIR=../../.run/devnet RISK_API=<URL> node src/agent.mjs all
RPC=https://api.devnet.solana.com RUN_DIR=../../.run/devnet RISK_API=<URL> node src/llm.mjs "Trade the clean memecoins: \$10 per coin, ask me before anything amber."
```

The vault is reused (created once); each run adds new markets and funds the vault on them through `fund`.
If the phone owns the vault, set `OWNER_PUBKEY=<phone wallet>` in step 2 instead of using `keys/owner.json`.

## Run the interactive scenarios (web « Launch center »)
`POST /demo/scenario {scenario: attack|green|amber|exit}` needs, on the deployed service:
| Variable | Used by | What |
|---|---|---|
| `SIFT_BOT_SECRET` | all scenarios | the agent key that signs buys/sells |
| `SIFT_MAKER_SECRET` | green / exit | the market maker: before an order, it places a small ask and bid **at the attested price**, so the demo fills whatever the age of the world |
| `SIFT_PAYER_SECRET` | exit | the mint authority of the staged replica: it funds a staged position through `fund` (mint + Deposit), so the red sell has something to sell |

Without the maker key, buys use the world price within the collar; without the payer/mint authority, `exit` refuses with an explicit reason instead of pretending.
Smoke test on a running demo server: `curl -s -X POST :8791/demo/scenario -H 'content-type: application/json' -d '{"scenario":"exit"}' | jq .steps`.

## Sandbox vaults (jury path without a wallet)
`POST /demo/sandbox/fund {owner}` sends **0.05 devnet SOL** from `SIFT_PAYER_SECRET` so a visitor can create and
sign their own vault in the browser (`/mobile/` → Vault → Start a sandbox vault). The private key is generated in the
browser/phone and never reaches the server.
| Rule | Value |
|---|---|
| Amount | 0.05 SOL (50 000 000 lamports) |
| Once per address | second call → 429 |
| Already holds > 0.02 SOL | 409 |
| Per IP and per hour | 3 (429 with the retry time) |
| Global per UTC day | 100 (≈ 5 SOL worst case) |
| Funder floor | 0.3 SOL → 503 `sandbox funding is temporarily exhausted` |
Counters are in memory: a redeploy resets them. The funder must be the **quote mint authority** as well
(`SIFT_PAYER_SECRET`), otherwise `/demo/try` fails with `funding failed: program error 4` (OwnerMismatch).
Recharge the funder from the deployment wallet: `solana transfer <funder pubkey> 5 --url devnet --keypair keys/funder.json`.
Smoke test: `curl -s -X POST :8797/demo/sandbox/fund -H 'content-type: application/json' -d '{"owner":"<base58>"}' | jq .`
Tests: `node --test services/app/test/*.test.mjs`.

## Before recording (program build)
The devnet program must be the build that contains the review fixes (IOC buys, Token-2022 extension checks, 10-minute approval window). Compare the local artifact with the chain before the demo:
`anchor build --no-idl` then check that the deployed ProgramData hash matches `target/deploy/guard.so` (or redeploy with the upgrade authority wallet). A stale build still refuses red coins, but its buys can rest on the book instead of being ImmediateOrCancel.
Upgrade authority of the current deployment: `8HXDeKCqyEoQ7mbtXkiEDVcQGAJpagw5juKsnJXzT3Fw`. Redeploy (same program id, same attestation format):
```bash
cd programs/guard && anchor build --no-idl
solana program deploy --url devnet \
  --program-id target/deploy/guard-keypair.json \
  --upgrade-authority <path to the 8HXDeKC… keypair> \
  target/deploy/guard.so
```
