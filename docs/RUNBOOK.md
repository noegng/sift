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
