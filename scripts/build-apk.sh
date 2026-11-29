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
# arm64-v8a seulement : vrais téléphones, Seeker et émulateur Apple Silicon (APK ~40 Mo au lieu de ~140 Mo pour 4 ABI).
# ABIS=armeabi-v7a,arm64-v8a,x86,x86_64 pour un APK universel.
(cd android && ./gradlew assembleRelease --no-daemon -q -PreactNativeArchitectures="${ABIS:-arm64-v8a}")
mkdir -p dist && cp android/app/build/outputs/apk/release/app-release.apk dist/sift.apk
echo "ok : apps/mobile/dist/sift.apk → $api"
