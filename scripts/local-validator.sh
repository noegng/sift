#!/usr/bin/env bash
# Validateur local hors ligne avec Manifest + guard (même chose que les tests), qui reste allumé.
# Usage : bash scripts/local-validator.sh   (Ctrl-C pour arrêter)
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
validator="${SOLANA_TEST_VALIDATOR:-$(ls -d "$HOME"/.local/share/solana/install/releases/stable-*/solana-release/bin/solana-test-validator | tail -1)}"
exec "$validator" --reset --quiet --ledger "${LEDGER:-$root/.run/ledger}" --rpc-port "${PORT:-8899}" \
  --bpf-program MNFSTqtC93rEfYHB6hF82sKdZpUDFWkViLByLd1k1Ms "$root/programs/guard/programs/guard/tests/fixtures/manifest.so" \
  --bpf-program 6d6qg9JWf6ziicgJPoFFNk2GSM1qWJVcYKAGKcsdHC2m "$root/programs/guard/target/deploy/guard.so"
