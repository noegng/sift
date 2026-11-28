#!/usr/bin/env bash
# Construit l'APK release de l'app Seeker, pointée vers l'URL publique du service.
# Usage : bash scripts/build-apk.sh https://<service>.up.railway.app
# Sortie : apps/mobile/dist/sift.apk (ignoré par git ; à joindre à une Release GitHub)
set -euo pipefail
api="${1:?URL publique du service (https://…)}"
root="$(cd "$(dirname "$0")/.." && pwd)"
export JAVA_HOME="${JAVA_HOME:-/Applications/Android Studio.app/Contents/jbr/Contents/Home}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export EXPO_PUBLIC_SIFT_API="$api"
cd "$root/apps/mobile"
[ -d android ] || npx expo prebuild -p android --no-install
(cd android && ./gradlew assembleRelease --no-daemon -q)
mkdir -p dist && cp android/app/build/outputs/apk/release/app-release.apk dist/sift.apk
echo "ok : apps/mobile/dist/sift.apk → $api"
