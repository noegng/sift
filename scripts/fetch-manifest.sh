#!/usr/bin/env bash
# Récupère le programme Manifest déployé sur devnet, pour les tests hors ligne du programme guard.
set -euo pipefail
out="$(dirname "$0")/../programs/guard/programs/guard/tests/fixtures/manifest.so"
solana program dump -u devnet MNFSTqtC93rEfYHB6hF82sKdZpUDFWkViLByLd1k1Ms "$out"
echo "ok : $out"
