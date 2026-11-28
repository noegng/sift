# Deck brief — Sift (for a slide generator or for us)

16:9, **6 slides**, for a pitch of about 3 minutes plus questions (Demo Day, Tue Dec 1). Speaker notes under each slide. At most 25 words of text per slide, at most 3 bullets, one idea per slide.

## Positioning
Most teams will show "an AI agent that trades with spending caps" (the organizers' own example) or a rug checker. Within 10 seconds the deck must show that ours is bigger: **the agent never holds the money, and the refusal happens in a Solana program, checked on-chain, even when the agent is fooled.**

## Tracks and what each judge looks for
- Best App Overall: a real Rust program on devnet, a working demo, a clear product.
- Agentic: "AI and Solana each do real work" → Claude decides and explains; the program holds funds and enforces.
- DeFi: trading tools → real orders on Manifest, the owner's mandate as code.
- Seeker: native app, wallet flow → approve and kill signed with Mobile Wallet Adapter.

## Slides
1. **Title (0:00-0:10).** "Your trading agent can't buy a rug." Product name Sift, the yellow live figure from the site as the only image.
2. **The problem (0:10-0:35).** "Memecoin numbers are manufactured." Three facts from live data, read at recording time: share of new coins rated red; one coin's shown volume vs organic volume; "creator already rugged". Notes: agents read these numbers literally, and coins can talk to agents (prompt injection).
3. **What we built (0:35-1:00).** The checkpoint picture from the site (6 stations). One line: "The vault is the trader. The program checks every buy." Notes: Ed25519 attestation in the same transaction; mint read on-chain; owner's limits.
4. **Live demo (1:00-2:20).** A checklist the audience can follow: "Green coin: bought by Claude" · "Amber: my thumb" · "Booby-trapped coin: refused on-chain at the mint check" · "Red coin: sold anyway, sells are never blocked" · "Kill: agent stopped".
5. **Why it holds (2:20-2:45).** Three bullets: "Server wrong? The program reads the mint itself — station 2 stops before the verdict." "Agent fooled? It never had the money." "Something off? Sells never blocked, one tap kills." Notes: 71 end-to-end checks on the real Manifest program; Token-2022 traps refused; the 115-byte attestation is verifiable in the judge's browser (SHA-256 + Ed25519).
6. **Why Solana, next (2:45-3:00).** "≈15k compute units per guarded buy, Token-2022 metadata on-chain, Seeker in hand." Next: several independent oracles, mainnet with small amounts. Tagline again, site URL, QR to the repo.

## Visual direction
White ground, ink #101418, one yellow slab #ffd84a for the single key figure. Colour only carries meaning: green = the agent may buy, amber = you decide, red = refused. Manrope 800 for titles, Manrope for text. No robots, brains, shields, padlocks, glowing circuits or stock photos.

## Honesty rules
Never invent numbers, users, partners or volumes. Every figure comes from the live site at recording time. Say that markets are devnet replicas (no real money) and that the booby-trapped coin is staged by us.

## Placeholders to fill
Screenshot of the site's first screen; the checkpoint after "Replay the attack"; the phone's Approvals and Kill screens; the explorer page of the refused transaction.
