#!/usr/bin/env bash
# Lance les tests E2E du programme guard, hors ligne :
# validateur local Agave 4.4.1 avec le vrai Manifest (fixtures/manifest.so) et guard.so (anchor build).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$here/.."
validator="${SOLANA_TEST_VALIDATOR:-$(ls -d "$HOME"/.local/share/solana/install/releases/stable-*/solana-release/bin/solana-test-validator | tail -1)}"
manifest="$root/programs/guard/tests/fixtures/manifest.so"
guard="$root/target/deploy/guard.so"
[ -f "$manifest" ] || { echo "manquant : $manifest (scripts/fetch-manifest.sh)"; exit 1; }
[ -f "$guard" ] || { echo "manquant : $guard (anchor build --no-idl)"; exit 1; }
port="${PORT:-8899}"
if curl -s -m 1 "http://127.0.0.1:$port" >/dev/null 2>&1; then echo "le port $port est déjà pris : un validateur tourne déjà ?"; exit 1; fi
ledger="$(mktemp -d)"
mkdir -p "$root/.run"
"$validator" --reset --quiet --ledger "$ledger" --rpc-port "$port" \
  --bpf-program MNFSTqtC93rEfYHB6hF82sKdZpUDFWkViLByLd1k1Ms "$manifest" \
  --bpf-program 6d6qg9JWf6ziicgJPoFFNk2GSM1qWJVcYKAGKcsdHC2m "$guard" > "$root/.run/validator.log" 2>&1 &
pid=$!
trap 'kill $pid 2>/dev/null; wait $pid 2>/dev/null; rm -rf "$ledger"' EXIT
for _ in $(seq 1 60); do
  curl -s -m 1 "http://127.0.0.1:$port" -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' | grep -q ok && break
  sleep 1
done
node "$here/guard.e2e.mjs" "http://127.0.0.1:$port"
