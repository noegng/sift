# Security model of the guard program

Threat model: **the agent is untrusted** (buggy, prompt-injected or compromised), the **risk server is a trusted signer that may be wrong or compromised**, the **owner is sovereign**. Every guarantee below has at least one end-to-end test in `programs/guard/tests/guard.e2e.mjs` (71 checks, real Manifest program).

## What the program guarantees
| # | Guarantee | How | Tests |
|---|---|---|---|
| 1 | The agent never holds funds | The vault PDA is the Manifest trader; the agent key can only call `buy`, `sell`, `request_buy` | all buy/sell cases |
| 2 | No buy without a fresh attestation from the configured oracle, for this exact mint and this exact vault | Ed25519 precompile in the previous instruction, read through the Instructions sysvar; key, vault (`config`), mint, expiry checked | 2, 3, 4, 6, 7 |
| 3 | A signed verdict cannot be altered or pointed elsewhere | The precompile rejects a modified message; offsets that point at another instruction are refused | 15, 16 |
| 4 | Red is never bought by the agent; amber only with the owner's signature | verdict switch; `BuyRequest` + `approve_buy` signed by the owner within 10 minutes | 5, 8, 9, 23-30 |
| 5 | Checks the server cannot fake | The program reads the mint itself: mint authority, freeze authority, and Token-2022 traps (permanent delegate, transfer hook, non-transferable, frozen by default, transfer fee > 5%); the mint must be the market's base token | 10, 11, 12, T.* |
| 6 | The owner's mandate holds | price collar around the attested price, per-trade cap in dollars, daily budget, size cap | 13, 14, 14b, 18 |
| 7 | Buys never linger on the book | agent buys are ImmediateOrCancel: filled now or cancelled | 17 |
| 8 | You can always exit | sells need no attestation and are never blocked by a verdict (collar and kill still apply) | 20, 21, 22 |
| 9 | The owner can stop everything | `kill` sets the flag (and cancels given orders); only the owner can kill, unkill, rotate the oracle, withdraw | 31-41, 34b |
| 10 | Funding is open, trading through it is not | `fund` only forwards Manifest ClaimSeat and Deposit signed by the vault | f1-f4 |

## What it does not guarantee (accepted, documented)
- **A compromised oracle** can green-light a scam that passes the on-chain checks, **within the owner's limits** (per-trade cap, daily budget). Mitigation: rotate with `set_oracle`, kill. Production: several independent oracles (2 of 3), key in an HSM.
- **An attestation can be reused for 120 s** on the same vault and mint. Bounded by the caps; a verdict that turns red is enforced within two minutes.
- **Sells without an attestation** use the owner's reference price for the collar; if the risk server is down, the agent may be unable to sell inside the collar. The owner can always cancel and withdraw with `forward`.
- **`fund` griefing:** anyone can make the vault claim a seat on any Manifest market (rent paid from the vault's SOL) or deposit tokens already sitting in the vault's token accounts. Funds stay the vault's; keep the vault's SOL balance low.
- **Off-chain signals** (bundled supply, bot volume, creator history, holder concentration) are only as good as Jupiter's organic score and RugCheck; a coin we cannot fully check is amber, never green.

## Review notes (Nov 28)
Found and fixed during review: unchecked Token-2022 extensions (now refused on-chain), resting buy orders that could fill after a verdict changed (now IOC), an approval window tied to the 120 s attestation (now 10 minutes from the request), `approve_buy` not checking that the mint passed matches the request.
