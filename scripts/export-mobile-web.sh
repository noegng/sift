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
# /mobile est pensé pour un téléphone : sur ordinateur, on l'affiche dans un cadre de 430 px centré.
python3 - "$out" <<'PY'
import pathlib, sys
root = pathlib.Path(sys.argv[1])
style = '''<style id="sift-phone-frame">@media (min-width: 560px){html{background:#0A0A09}body{display:flex;justify-content:center}#root{width:430px;max-width:430px;box-shadow:0 0 0 1px #2A2B30,0 30px 80px rgba(0,0,0,.65)}}</style>'''
for page in root.rglob('*.html'):
    html = page.read_text()
    if 'sift-phone-frame' in html:
        continue
    page.write_text(html.replace('</head>', style + '</head>', 1))
PY
rm -rf ../web/mobile && mv "$out" ../web/mobile
echo "ok : apps/web/mobile ($(grep -rl 'assets/vendor/' ../web/mobile | wc -l | tr -d ' ') fichiers réécrits)"
