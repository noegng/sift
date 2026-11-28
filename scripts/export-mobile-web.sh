#!/usr/bin/env bash
# Exporte la version navigateur de l'app dans apps/web/mobile (servie sous /mobile).
# Expo range polices et icônes sous assets/node_modules, que Railway n'envoie jamais : on les déplace dans
# assets/vendor et on réécrit les chemins dans l'export.
set -euo pipefail
cd "$(dirname "$0")/../apps/mobile"
out="$(mktemp -d)/mobile-web"
npx expo export -p web --output-dir "$out" > /dev/null
mv "$out/assets/node_modules" "$out/assets/vendor"
grep -rl "assets/node_modules/" "$out" | while read -r f; do sed -i '' 's#assets/node_modules/#assets/vendor/#g' "$f"; done
rm -rf ../web/mobile && mv "$out" ../web/mobile
echo "ok : apps/web/mobile ($(grep -rl 'assets/vendor/' ../web/mobile | wc -l | tr -d ' ') fichiers réécrits)"
