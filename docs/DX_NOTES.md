# Developer experience notes (frictions we hit, for the sponsors)

| Tool | Friction | What we did |
|---|---|---|
| `@cks-systems/manifest-sdk` 0.2.38 | The ESM build fails under Node (extensionless imports); `createDepositInstruction` appends one extra byte (`traderIndexHint`) that the deployed program's strict Borsh decoder rejects | Load it through `createRequire`; trim the last byte of the deposit instruction |
| Manifest docs | No published offset for `MarketFixed.base_mint`; we needed it to check on-chain that a mint is the market's base token | Read it from the account (offset 16) and test it on every market creation |
| Solana devnet public RPC | 429 "Too many requests for a specific RPC call" quickly, including on WebSocket subscriptions used by `confirmTransaction` and the `spl-token` helpers | Throttled fetch with backoff on 429, confirmation by polling `getSignatureStatuses`, instruction batches instead of helpers |
| Mainnet public RPC | `getTokenLargestAccounts` returns 429 even for a single call | Holder concentration from RugCheck and Jupiter instead |
| Devnet faucet | RPC faucet closed (code 410) | faucet.solana.com with GitHub login |
| Agave CLI | `active_release` pointed at 4.1.2 while 4.4.1 was installed; v1 transactions failed on the older validator | Call the 4.4.1 binaries by full path |
| Anchor 1.2.2 | `anchor_lang::solana_program::sysvar::instructions::load_instruction_at_checked` no longer re-exported | Depend on `solana-instructions-sysvar` directly |
| RugCheck API (no key) | Rate limit of ~15 requests per second, some reports take > 20 s on new tokens | Client-side limiter at 8/s, 6 s timeout, missing data → amber |
| Jupiter Tokens API v2 | Excellent: organic volume and audit fields for free, ~100 ms | Main risk signal |
