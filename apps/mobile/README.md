# Sift — Android app (Solana Seeker track)

Native Android app (Expo / React Native) for **Sift**: "Your trading agent can't buy a rug."
The owner watches live memecoin risk verdicts, creates the on-chain vault, approves amber buys and hits **KILL**, all signed on the phone with **Mobile Wallet Adapter**. Cluster: **devnet**.

## Template

Created with the official Solana Mobile CLI (v0.6.0), non-interactive:

```bash
npx solana-mobile@latest create mobile --template expo-web3js-minimal --pm npm --skip-git --skip-install
npm install --ignore-scripts   # the CLI runs the same install; it failed once on a just-published @babel version, retried OK
```

Template: `expo-web3js-minimal` (`gh:solana-mobile/templates/mobile/expo-web3js-minimal`), Expo SDK 58, React Native 0.88, `@solana/web3.js` 1.x.
Template structure is kept: `app/` (expo-router), `components/app-providers.tsx` (`MobileWalletProvider` from `@wallet-ui/react-native-web3js`, which wraps `@solana-mobile/mobile-wallet-adapter-protocol-web3js`), `features/account`, `features/network`, `polyfill.js`, `metro.config.js`.

## Where Mobile Wallet Adapter is used (in code)

| Action                            | Program instruction          | File                                                       |
| --------------------------------- | ---------------------------- | ---------------------------------------------------------- |
| Connect / disconnect owner wallet | MWA `authorize`              | `components/wallet-card.tsx` (`useMobileWallet().connect`) |
| Create vault + limits             | `init` (`initIx`)            | `hooks/use-guard.ts` → `createVault`                       |
| KILL / Unkill                     | `kill` / `unkill`            | `hooks/use-guard.ts` → `kill`, `unkill`                    |
| Approve / Reject amber buy        | `approve_buy` / `cancel_buy` | `hooks/use-guard.ts` → `approve`, `reject`                 |

Every transaction is built with the shared client `packages/guard-client` (program `6d6qg9JWf6ziicgJPoFFNk2GSM1qWJVcYKAGKcsdHC2m`), simulated first (readable program error before the wallet opens), then signed and sent by the wallet with MWA `signAndSendTransactions` (`lib/guard.ts` → `sendWithWallet`).

## Screens

- **Trending** (`app/(tabs)/index.tsx`): live mainnet list from the risk server (`GET /feed?list=trending1h|trending5m|recent`), green / amber / red badge, red coins folded behind "N hidden", separate read-only **Verified** tab.
- **Token** (`app/token/[mint].tsx`): real vs. displayed numbers (human volume vs. total volume, top 10 wallets, holders, mint and freeze authority, creator history), the verdict sentence and its reasons, "Devnet replica of …" when `replicaOf` is set.
- **Vault** (`app/(tabs)/vault.tsx`): the vault read on devnet (`decodeConfig` of `configPda(owner)`: max per trade, daily budget, spent today, collar, killed), **Create vault** form (mandate text → limits → sign), big **KILL** / Unkill button, settings.
- **Approvals** (`app/(tabs)/approvals.tsx`): pending `BuyRequest` accounts of the vault (`getProgramAccounts`, filter on `config`), Approve / Reject.
- **Journal** (`app/(tabs)/journal.tsx`): `GET /activity`, one sentence per event, devnet Explorer link.
- **Refusal alert** (`providers/journal-provider.tsx`, `components/refusal-alert.tsx`): the journal is polled every 4 s from the app root; a new `refused` event makes the phone vibrate and shows a banner on any screen.

## Configuration

Variables are read **at build time** (`EXPO_PUBLIC_*`, baked into the JS bundle). Copy `.env.example` to `.env`.

| Variable                                           | Default                         | Use                                                                                                                           |
| -------------------------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `EXPO_PUBLIC_SIFT_API`                             | `http://10.0.2.2:8787`          | Risk server URL (10.0.2.2 = host machine seen from the Android emulator)                                                      |
| `EXPO_PUBLIC_SIFT_RPC`                             | `https://api.devnet.solana.com` | Devnet RPC                                                                                                                    |
| `EXPO_PUBLIC_SIFT_MARKET`                          | empty                           | Manifest market where the vault has a seat (used by KILL). Empty = `/health` `market`, then markets of coins the agent traded |
| `EXPO_PUBLIC_SIFT_BOT` / `EXPO_PUBLIC_SIFT_ORACLE` | empty                           | Public keys pre-filled in Create vault (oracle is also read from `/health`)                                                   |

The risk server URL and the KILL market can also be changed in the app (Vault → Settings), stored on the device. No secret is ever needed by the app.

## Run and check without the Android SDK

```bash
cd apps/mobile
npm install --ignore-scripts
npx tsc --noEmit                               # typecheck
npx expo lint                                  # lint
npx expo export --platform android             # JS bundle for Android, no native build
EXPO_PUBLIC_SIFT_API=http://localhost:8787 npx expo start --web   # browser preview of the screens (no wallet on web)
```

## Build the APK (needs the Android SDK)

### One-time setup in Android Studio (Noé)

1. Open Android Studio → **More Actions → SDK Manager**: install **Android SDK Platform 36** (or the latest offered), **Android SDK Build-Tools**, **Android SDK Platform-Tools**, **Android Emulator**, and under SDK Tools **NDK (Side by side)** and **CMake** (React Native native modules). The SDK goes to `~/Library/Android/sdk`.
2. **More Actions → Virtual Device Manager**: create a Pixel device with a recent Google APIs system image (arm64 on Apple Silicon), start it.
3. Shell environment (add to `~/.zshrc`):
   ```bash
   export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
   export ANDROID_HOME="$HOME/Library/Android/sdk"
   export PATH="$PATH:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator"
   ```
4. Check: `npx -y solana-mobile@latest doctor`.
5. **Wallet on the emulator**: install Solana Mobile's **Fake Wallet** (MWA test wallet, `fakewallet` module of `github.com/solana-mobile/mobile-wallet-adapter`, `android/` project: open it in Android Studio and run `fakewallet` on the emulator). Fund its devnet address with https://faucet.solana.com (the owner pays the vault rent and fees, ~0.01 SOL). Any MWA wallet that supports devnet also works (on a Seeker: Seed Vault wallet).

### Build

```bash
cd apps/mobile
cp .env.example .env            # set EXPO_PUBLIC_SIFT_API (public https URL for the jury APK)
npx expo prebuild -p android    # generates android/ (git-ignored)

# Dev build on the running emulator (needs Metro running):
npx expo run:android

# Standalone APK for the jury (JS bundled, no Metro needed; signed with the debug key):
cd android && ./gradlew assembleRelease
# → android/app/build/outputs/apk/release/app-release.apk
adb install -r app/build/outputs/apk/release/app-release.apk
```

Cleartext HTTP is allowed (`expo-build-properties`, `usesCleartextTraffic`) so the emulator can reach `http://10.0.2.2:8787`; use https for the public server anyway.

## Shared program client

The app imports `@sift/guard-client`, which is **not installed**: `metro.config.js` maps it to `../../packages/guard-client/src/index.js` and forces its own imports (`@solana/web3.js`) to resolve in `apps/mobile/node_modules` (one web3.js copy in the bundle). Types: `types/guard-client.d.ts`. API types are imported type-only from `services/risk/src/types.ts` (`@risk-types` path in `tsconfig.json`).
