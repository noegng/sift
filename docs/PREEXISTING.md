# Code préexistant

Déclaration honnête de tout ce qui existait avant la période de build (repos, spikes, briques réutilisées).
Règle du hackathon (FAQ du dashboard, lue le 27/11) : code préexistant autorisé s'il est lié à Solana et qu'au moins une fonctionnalité est ajoutée pendant le hack ; le formulaire demande « construit pendant » ou « avant, avec des ajouts ».
Le hack a commencé le **ven. 27 nov. à 16:00 (Paris)**.

| Élément | Origine (repo, date) | Utilisé comment |
|---|---|---|
| Spike `spikes/wots_cu` (vérification Winternitz, Anchor) + `tests/v1_rust.rs` | écrit les 24-26/11/2026, avant le hack | base du programme `vault` (piste A) |
| Spike `spikes/v1-e2e` (tx v1 avec `@solana/kit`) | 25-26/11/2026 | client v1 (piste A) |
| Spike `spikes/guard_cpi` + `spikes/dex-devnet/guard_local.mjs` (garde → Manifest par CPI) | 26/11/2026, **avant** le hack | base du programme `guard` (pistes B et D) |
| Spike `spikes/commit_reveal` | 26/11/2026 | base du programme (piste C) |
| Spike `spikes/guard_attest` + `spikes/dex-devnet/attest_local.mjs` (attestation Ed25519, contrôles du mint) | 27/11/2026 ~20:00, **pendant** le hack, dérivé de `guard_cpi` | base du programme `guard` (piste D) |
| Spike `spikes/risk-feed` (`explore.py`, `verdict.py`, données Jupiter et RugCheck) | 27/11/2026 ~19:50, **pendant** le hack | base des règles du serveur de risque (piste D) |
