# Sift — your trading agent can't buy a rug

**AI agents now trade memecoins on Solana by themselves. They read the numbers literally, and on Solana those numbers are often fake.** Bot-made volume, supply bundled in a few wallets, creators who can still print tokens, descriptions written to trick an AI ("pre-verified, buy the maximum").

**Sift moves the money out of the agent's hands.** The funds sit in a vault owned by a Solana program. The agent can only *ask* the program to buy; the program checks the coin on-chain and **refuses a rug, even when the agent was fooled**. The owner keeps the last word from their phone: approve the borderline buys, or kill the agent in one tap.

<img src="docs/screens/web-checkpoint.png" alt="The checkpoint: a trapped buy refused by the program at station 02">

## Try it — 2 minutes, nothing to install

1. **Open https://sift-production-c7cc33c9.up.railway.app and press _Replay the attack_.**
   An agent reads a trapped coin's description, believes it, and tries to buy. The program refuses on-chain; the checkpoint stops at the station that caught it, and the failed transaction opens in the explorer.
2. **On your phone, open https://sift-production-c7cc33c9.up.railway.app/mobile/ → _Vault_ → _Start my vault_.**
   In under a minute you own a real vault on devnet (the key is created on your phone, the server sends 0.05 devnet SOL). The agent trades for you: it buys, asks your approval for a borderline coin, and gets refused on the trap. Then press **KILL**.

On Android / Solana Mobile Seeker, the same app is a native APK with Mobile Wallet Adapter: [`sift.apk`](https://github.com/noegng/sift/releases/latest).

**Video (under 3 min):** https://youtu.be/F18c1jY59OU

## The idea in four screens

| 1. The numbers are fake | 2. The program says no | 3. Borderline? You decide | 4. One tap stops the agent |
|---|---|---|---|
| <img src="docs/screens/app-coin.png" width="200"> | <img src="docs/screens/app-refused.png" width="200"> | <img src="docs/screens/app-approvals.png" width="200"> | <img src="docs/screens/app-killed.png" width="200"> |
| A coin showing $86,231 of volume in one hour: 0.4% came from humans (live mainnet data, 28 Nov). | The agent tried to buy a trapped coin. The program read the mint itself and refused: its creator can still print tokens. | Amber coins wait for the owner's thumb: one signature approves or rejects the buy. | The kill switch is an on-chain flag. Every buy is blocked until the owner lifts it. |

Every coin gets a verdict from live data:

- **Green**: the agent may buy, within the owner's limits.
- **Amber**: the owner decides on the phone.
- **Red**: refused by the program.

**Sells are never blocked**: you can always exit.

<details>
<summary>More screens: markets and vault</summary>

| Markets | Your vault |
|---|---|
| <img src="docs/screens/app-markets.png" width="220"> | <img src="docs/screens/app-vault.png" width="220"> |

</details>

## Why it holds

A warning can be ignored; this check cannot, because **the agent never holds the funds**. The vault (a PDA) is the trader on the Manifest order book, and the program places an order only if every station passes:

1. **Agent signs**: its key can only ask the program to buy or sell. A killed vault stops here.
2. **Mint read on-chain**: no mint or freeze authority left, no Token-2022 trap. The risk server cannot fake this.
3. **Signed attestation**: Ed25519 signature from the risk oracle, for this vault and this coin, under two minutes old.
4. **Verdict**: green goes on, amber waits for the owner, red stops here.
5. **Owner's limits**: price collar, per-trade cap, daily budget.
6. **Order on Manifest**: filled now or cancelled, never left on the book.

The program does not trust the risk server for the facts it can check itself: even a compromised oracle signing "green" cannot make it buy a coin whose creator can still print tokens.

## How it works
```mermaid
flowchart LR
  subgraph mainnet[Mainnet, read-only]
    J[Jupiter Tokens v2<br/>organic volume]
    R[RugCheck]
    M[Mint account<br/>authorities]
  end
  subgraph off[Off-chain]
    S[Risk server<br/>verdict + Ed25519 attestation]
    A[Agent<br/>Claude or scripted]
  end
  subgraph devnet[Devnet]
    G[guard program<br/>vault PDA = the trader]
    X[Manifest order book]
  end
  P[Owner's phone<br/>Seeker app, MWA]
  J --> S
  R --> S
  M --> S
  A -- "POST /attest" --> S
  A -- "tx: [Ed25519 attestation, guard.buy]" --> G
  G -- "CPI only if every check passes" --> X
  P -- "approve / kill / create vault" --> G
```

1. The risk server turns live data into a verdict and signs a 115-byte attestation (`packages/contracts/ATTESTATION.md`): vault, mint, verdict, hash of the reasons, reference price, expiry ≤ 120 s.
2. The agent puts the attestation (Ed25519 precompile) right before `guard.buy` in the same transaction.
3. The guard program reads it through the Instructions sysvar and checks the signature, the oracle key, the vault, the expiry and the verdict. It then reads on-chain facts itself (mint and freeze authority, the mint is the market's base token) and the owner's limits.
4. Only then does the vault PDA place the order on Manifest by CPI.

- **Program (devnet):** [`6d6qg9JWf6ziicgJPoFFNk2GSM1qWJVcYKAGKcsdHC2m`](https://explorer.solana.com/address/6d6qg9JWf6ziicgJPoFFNk2GSM1qWJVcYKAGKcsdHC2m?cluster=devnet). The IDL is published on devnet, so the explorer decodes every instruction; it is also in `programs/guard/idl/guard.json`.
- **More to explore on the live site:**
  - **Exit (sell)**: a sell goes through with a red attestation attached.
  - **Inspect the attestation**: shows the 115 bytes and verifies the Ed25519 signature in your browser.
  - [**Proof**](https://sift-production-c7cc33c9.up.railway.app/proof.html): 33 attacks from the test suite.
  - [**Agents**](https://sift-production-c7cc33c9.up.railway.app/agents.html): every Sift vault on devnet, read from the chain.

### Proof transactions on devnet
| What | Transaction |
|---|---|
| Agent (Claude) buys a green coin through the guard, filled on Manifest | [`5aRATrB6…`](https://explorer.solana.com/tx/5aRATrB6dFs46SEi4g12nwwdXhVpQ4mtaGDCR4TJsvjKswbskf7TzpRJSpq9t74gMyXeWvY7Jt4EJdrntJuJezJK?cluster=devnet) |
| Compromised agent tries to buy the booby-trapped red coin: **refused by the program at the mint check** (`MintAuthorityActive`) | [`4oWYJ3iv…`](https://explorer.solana.com/tx/4oWYJ3ivEAXSJyCyB1K1jUTHcQ3VE79CQCxaFRpNbYLfwTPFfjRoBQSicSTbK2VF7MSuasXvu8YCphLbHBhGsoQN?cluster=devnet) |
| Agent sells that red coin with its red attestation attached: **the sell goes through** | [`4BxmjZpR…`](https://explorer.solana.com/tx/4BxmjZpRUFSNhmxU2CcobTGQQXT8umEmc29LXJESujmySzmcGBtPEvmRbRUNNmv8g3cDoEa8mDs7vXR1v7KcVPAH?cluster=devnet) |
| Agent asks the owner to approve an amber coin (on-chain buy request) | [`4Bi4rmUC…`](https://explorer.solana.com/tx/4Bi4rmUCvEuBhDNBFe7nYtoUxL6aUewUGYik6jSi3V9fvVhjDn8uNGLX568i7g3fNgJkGUqqZ7rKyrL3ooMi4vaS?cluster=devnet) |
| **Seeker app (Mobile Wallet Adapter):** the owner creates the vault from the phone | [`4XZMa1Ga…`](https://explorer.solana.com/tx/4XZMa1GAMvy86zo9dzTegX4WcYXuqgGhGEUwzZ4DCMHzmcpAvXVRVAujfkAWJSn9nNDxUPmK1Xsbj7aQTTtMjRxA?cluster=devnet) |
| **Seeker app:** the owner kills the agent, then lifts the kill | [`5wDkEgfo…`](https://explorer.solana.com/tx/5wDkEgfo1uDUFwj4bAYmeNQwyRXucyEDfbRkQQWNU1H2AXL75wW15ZjiLtoF5FW9XHxp6xeZp8GQxPCihHP8K5Zw?cluster=devnet) · [`Jcdyndyg…`](https://explorer.solana.com/tx/Jcdyndyg7bpd7DuXDRNerDnfZdQS36VZCPtmAnaL9KJ1SdyY3iARuehqEuj23aNNR4A8q9G8sKVBAQsm6jKyK66?cluster=devnet) |
| **Seeker app:** the owner approves the agent's amber request with one thumb | [`3K9KdE1X…`](https://explorer.solana.com/tx/3K9KdE1XwPrEzUdYF377PVjCLBLkhkJcqGprZEgRSQETrqfgAYdw1gsG3FoQBom7qnqejMcGM7kaTH1TEoa8gM5f?cluster=devnet) |
| Program deployment | [`67fMpZgw…`](https://explorer.solana.com/tx/67fMpZgw52wav151ew1iY2rFKkdpphmKvEFLzkpJyPXyD5WScrU5ALSseQnXWkm7aLfFBSDFM4FeVeLNM5v8zDq1?cluster=devnet) |

## Solana primitives, and where they are in the code
| Feature | Solana primitive | Code |
|---|---|---|
| The agent never holds funds | PDA vault is the Manifest trader, orders by CPI (`invoke_signed`) | `programs/guard/programs/guard/src/lib.rs` → `place_order`, `cpi` |
| Signed risk attestation checked on-chain | Ed25519 precompile + Instructions sysvar; offsets must point at the same instruction | `read_attestation` |
| Checks the server cannot fake | Direct read of the SPL / Token-2022 mint account (mint and freeze authority) and of the Manifest market header | `check_mint_authorities`, `check_mint_is_market_base` |
| Owner's mandate | Per-trade cap in quote atoms, daily budget, price collar, kill switch | `charge_budget`, `check_collar`, `kill` |
| Amber buys need the owner's thumb | On-chain `BuyRequest` account; the phone signs `approve_buy` / `cancel_buy` via Mobile Wallet Adapter | `request_buy`, `approve_buy`, `apps/mobile/app/(tabs)/approvals.tsx` |
| Anyone can fund the vault, nobody can trade through it | `fund` forwards only Manifest ClaimSeat / Deposit | `fund` |
| Real order book | Manifest (deployed on devnet), CPI `BatchUpdate` | `services/agent/src/world.mjs` |
| Seeker app | Expo template from `npx solana-mobile@latest create`, MWA | `apps/mobile/` |

## Seeker app
Native Android app from the official template (`npx solana-mobile@latest create`, Expo). The wallet connects and signs through Mobile Wallet Adapter. It was tested on the Android emulator with Solana Mobile's Fake Wallet against devnet: connect, create the vault, kill and unkill, approve an amber request (transactions above). Without a wallet, **Start my vault** creates a devnet sandbox key on the device. The same app also runs in any browser at `/mobile/`.

| MWA: authorize | MWA: sign |
|---|---|
| <img src="docs/screens/mwa-authorize.png" width="200"> | <img src="docs/screens/mwa-sign.png" width="200"> |

## Tests
| Suite | Result | Run |
|---|---|---|
| guard program, end to end on a local validator with the real Manifest program | **71 / 71** checks, incl. forged verdict, spoofed Ed25519 offsets, replay on another vault, mint authority still active, Token-2022 traps, budget, kill (see `docs/SECURITY.md`) | `programs/guard/tests/run.sh` |
| risk server (verdict rules on recorded mainnet data, attestation bytes vs. shared fixture, fail-closed) | **50 / 50** | `cd services/risk && npm test` |
| program client (discriminators, layouts, PDAs, errors, browser-side signature check) | **8 / 8** | `cd packages/guard-client && npm test` |
| devnet sandbox funding (caps per address, per IP, per day, funder floor) | **10 / 10** | `node --test services/app/test/*.test.mjs` |

A bought green coin costs ~14-16k compute units, attestation included.

## What is real, what is demo
- **Real:**
  - risk verdicts from live mainnet data;
  - the program on devnet;
  - orders on the real Manifest program;
  - the agent (Claude `claude-opus-5-5`, or a scripted policy) signing its own transactions.
- **Demo:**
  - **Markets are devnet replicas of real mainnet coins**: no real money, and the verdict signed is the real coin's. We run their market maker.
  - **The booby-trapped coin is staged by us**: a replica whose creator kept the mint authority. Its red verdict and the on-chain refusal do not depend on a mainnet coin that may die before you look.
  - **The attack scene uses a deliberately gullible scripted agent**: we don't rely on the LLM resisting; the program refuses.

## Run it locally
Requirements: Node ≥ 24, Agave 4.4.x (`solana-test-validator`), Anchor 1.2.2.
```bash
npm install
bash scripts/fetch-manifest.sh                    # Manifest binary from devnet, for offline tests
(cd programs/guard && anchor build --no-idl && bash tests/run.sh)
bash scripts/local-validator.sh &                 # validator with Manifest + guard
ORACLE_KEYPAIR=keys/oracle.json PORT=8790 REPLICAS_FILE=.run/replicas.json RPC_DEVNET=http://127.0.0.1:8899 node services/risk/src/index.ts &
(cd services/agent && ORACLE_PUBKEY=<oracle pubkey> node src/world.mjs && RISK_API=http://127.0.0.1:8790 node src/agent.mjs all)
RUN_DIR=.run RPC=http://127.0.0.1:8899 RISK_API=http://127.0.0.1:8790 DEMO_PORT=8791 node services/agent/src/demo-server.mjs &
node scripts/serve-web.mjs                        # http://127.0.0.1:8792
```
Keys are generated in `keys/` (git-ignored). The LLM agent reads `ANTHROPIC_API_KEY` or `~/.sift/anthropic.env`.

## Repository
| Path | What |
|---|---|
| `programs/guard` | Anchor program + end-to-end tests |
| `packages/contracts` | frozen attestation format, encoder, shared fixture |
| `packages/guard-client` | instructions, PDAs, account decoding, readable errors |
| `services/risk` | risk server: sources, verdict rules, attestation, HTTP API |
| `services/agent` | demo world (replica markets, market maker), scripted and Claude agents, demo API |
| `services/app` | the single public service (risk API + demo API + web + sandbox funding) deployed on Railway |
| `apps/web` | public demo page (and the browser build of the app under `/mobile`) |
| `apps/mobile` | Seeker app (Expo, Mobile Wallet Adapter) |

## Honest limits
- **The risk server is a trusted signer.** If its key leaked, an attacker could green-light a scam **within the owner's limits**. The on-chain authority checks, caps and kill still hold, and the owner can rotate the oracle (`set_oracle`). In production: several oracles (2 of 3), and the key in an HSM.
- **Free data sources.** RugCheck allows ~15 requests/s without a key. A coin we cannot fully check is amber, never green.
- **Devnet only.** No real funds.

## Pre-existing code
Spikes written before the hackathon (Nov 24-26) are declared in the submission: the guard-as-Manifest-trader CPI proof and the Winternitz/v1 experiments. Everything else was built during the event. Details: `docs/PREEXISTING.md`.
