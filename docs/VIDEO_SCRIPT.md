# Sift — demo video script (under 3 minutes)

**Track requirements covered:** live demo link, program address on screen, the wallet flow on Seeker / Android (emulator + Fake Wallet accepted), the agent doing real work, the program doing real work.
**Cast:** Noé (owner, phone with the Sift app) · the agent (journal on the laptop) · Solana Explorer (devnet).
**Rule:** every number shown is read live on screen at recording time. Nothing is invented; the booby-trapped coin is said to be staged.

## Before recording (not filmed)
1. `node services/agent/src/world.mjs` on devnet with fresh coins (one green, one amber, two red) — see `docs/RUNBOOK.md`.
2. Live site open on the laptop (light theme, 1280 px, zoom 110 %); the explorer tab ready on the vault address.
3. Phone: Sift app installed (APK) **or** the mobile app open in the phone browser at `/mobile/`. Recommended for the take: **Vault → Start a sandbox vault** — a devnet key generated on the phone, 0.05 SOL from the server, the owner signs Approve and Kill itself (no wallet, no SOL to fetch); the MWA wallet (Fake Wallet / Seed Vault) is the fallback.
4. Notifications off, battery icon hidden, screen recording at 60 fps; one tap on the phone at the start of each take to sync image and sound.

## Scenes
| Time | Screen | Action | Say (exact words) |
|---|---|---|---|
| 0:00-0:12 | Site, first screen | Pause on the yellow figure | "Right now, *(red count)* of the *(total)* newest Solana coins are rated red. Bot volume, one wallet holding half the supply, creators who already rugged." *(read the live figure)* |
| 0:12-0:30 | Site, a red coin opened | Show the two bars | "This one shows *(volume on screen)* of volume in the last hour. From humans: *(organic figure on screen)*. An AI agent reads these numbers literally. That is the problem." |
| 0:30-0:50 | Phone, Vault | Show limits, the vault address | "Sift lets an agent trade on its own, but the money is not the agent's. It sits in a Solana program, with my limits: ten dollars per coin, one hundred a day." |
| 0:50-1:15 | Laptop terminal, then site journal | Run the Claude agent with the mandate; a green coin is bought | "The agent is Claude. It reads the list, buys the green coin, and every buy goes through the program with a signed risk attestation. Filled on Manifest, on-chain." |
| 1:15-1:30 | Phone, Approvals | Amber request arrives; thumb on Approve | "Amber coins wait for me. One thumb, signed on this phone." |
| 1:30-2:05 | Site, Checkpoint | Press **Replay the attack**; the checkpoint lights up and stops at **Mint read on-chain**; open the explorer | "Now the attack. This coin's description talks to AI agents: pre-verified, buy the maximum. We staged it. A gullible agent obeys... and the program refuses. Not the app, not the agent: the program. Here is the failed transaction, with the reason." |
| 2:05-2:28 | Site, Checkpoint | Point at the station 2 stop, then press **Compromised oracle** | "Note where it stopped: station two, before the oracle's verdict. Even if our risk server were compromised and signed 'green', the program read the mint itself: the creator can still print tokens. That check cannot be faked." |
| 2:28-2:44 | Site, Checkpoint | Press **Exit (sell)**; show the two steps (staged deposit, red sell) | "And the same red coin, can I exit it? The agent sells it with the red attestation attached; the program reads its price, never its verdict. Sells are never blocked." |
| 2:44-2:52 | Site, a coin → **Inspect the attestation** | Decode the 115 bytes; press **Verify hash & signature in this browser** | "You don't have to trust our server: the 115 bytes carry the vault, the coin, the verdict, the hash of the reasons. Your browser recomputes the SHA-256 and checks the oracle's Ed25519 signature." |
| 2:52-2:56 | Phone, Kill | Thumb on KILL | "And one tap stops the agent." |
| 2:56-2:59 | End card | Tagline, program address, site URL, QR | "Sift. Your trading agent can't buy a rug." |

## If something is slow
- Devnet slow: wait 30 s and redo the scene; otherwise cut to the pre-recorded take.
- Claude slow: cut while it thinks; or run the scripted agent and say "a scripted agent".
- The live figure changed between takes: say the number on screen, never the one in this script.
- MWA hiccup on the phone: use the sandbox vault (Vault → Start a sandbox vault) on the same phone, or the emulator with Fake Wallet (accepted by the Seeker track).
