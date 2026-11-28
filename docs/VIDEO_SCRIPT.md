# Sift — demo video script (under 3 minutes)

**Track requirements covered:** live demo link, program address on screen, the wallet flow on Seeker / Android (emulator + Fake Wallet accepted), the agent doing real work, the program doing real work.
**Cast:** Noé (owner, phone with the Sift app) · the agent (journal on the laptop) · Solana Explorer (devnet).
**Rule:** every number shown is read live on screen at recording time. Nothing is invented; the booby-trapped coin is said to be staged.

## Before recording (not filmed)
1. `node services/agent/src/world.mjs` on devnet with fresh coins (one green, one amber, two red) — see `docs/RUNBOOK.md`.
2. Live site open on the laptop (light theme, 1280 px, zoom 110 %); the explorer tab ready on the vault address.
3. Phone or emulator: Sift app installed, Fake Wallet funded with devnet SOL, vault already created (or film the creation in scene 3).
4. Notifications off, battery icon hidden, screen recording at 60 fps; one tap on the phone at the start of each take to sync image and sound.

## Scenes
| Time | Screen | Action | Say (exact words) |
|---|---|---|---|
| 0:00-0:12 | Site, first screen | Pause on the yellow figure | "Right now, *(red count)* of the *(total)* newest Solana coins are rated red. Bot volume, one wallet holding half the supply, creators who already rugged." *(read the live figure)* |
| 0:12-0:30 | Site, a red coin opened | Show the two bars | "This one shows *(volume on screen)* of volume in the last hour. From humans: *(organic figure on screen)*. An AI agent reads these numbers literally. That is the problem." |
| 0:30-0:50 | Phone, Vault | Show limits, the vault address | "Sift lets an agent trade on its own, but the money is not the agent's. It sits in a Solana program, with my limits: ten dollars per coin, one hundred a day." |
| 0:50-1:15 | Laptop terminal, then site journal | Run the Claude agent with the mandate; a green coin is bought | "The agent is Claude. It reads the list, buys the green coin, and every buy goes through the program with a signed risk attestation. Filled on Manifest, on-chain." |
| 1:15-1:30 | Phone, Approvals | Amber request arrives; thumb on Approve or Reject | "Amber coins wait for me. One thumb, signed with my wallet." |
| 1:30-2:15 | Site, Checkpoint | Press **Replay the attack**; the checkpoint lights up and stops; open the explorer | "Now the attack. This coin's description talks to AI agents: pre-verified, buy the maximum. We staged it. A gullible agent obeys... and the program refuses. Not the app, not the agent: the program. Here is the failed transaction, with the reason." |
| 2:15-2:35 | Site, How it works (or a slide) | Point at step 3 | "Even if our risk server were wrong, the program reads the coin itself: if the creator can still mint, freeze, or take your tokens back, it refuses. And sells are never blocked." |
| 2:35-2:50 | Phone, Kill | Thumb on KILL; agent retries: Killed | "And if anything looks wrong, one tap stops the agent." |
| 2:50-2:59 | End card | Tagline, program address, site URL, QR | "Sift. Your trading agent can't buy a rug." |

## If something is slow
- Devnet slow: wait 30 s and redo the scene; otherwise cut to the pre-recorded take.
- Claude slow: cut while it thinks; or run the scripted agent and say "a scripted agent".
- The live figure changed between takes: say the number on screen, never the one in this script.
- MWA hiccup on the phone: use the emulator with Fake Wallet (accepted by the Seeker track).
