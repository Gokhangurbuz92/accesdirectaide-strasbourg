# AccesDirectAide — Android and iOS apps (B14)

Capacitor 8 shells around **https://www.accesdirectaide.fr**: the website stays the single source (same Content-Security-Policy, cookies,
service worker, six languages); the apps add native offline handling, App Links / Universal Links, icons and splash screens.
Decision record: `docs/adr/B14-mobile-shell.md`. Store texts and privacy answers: `store/`.

| Command (in `mobile/`) | What it does |
|---|---|
| `npm ci` | installs Capacitor (separate from the website's dependencies) |
| `npm run android:debug` | debug APK → `android/app/build/outputs/apk/debug/app-debug.apk` (JDK 21, Android SDK 36) |
| `npm run android:release` | signed AAB for Play (needs `ADA_ANDROID_KEYSTORE`, `ADA_ANDROID_KEYSTORE_PASSWORD`, `ADA_ANDROID_KEY_ALIAS`, `ADA_ANDROID_KEY_PASSWORD`, `ADA_VERSION_CODE`, `ADA_VERSION_NAME`) |
| `npm run ios:sim` | unsigned iOS simulator build (Xcode 26+) |
| `npm run assets` | regenerates icons, splash screens and store graphics from `public/logo.svg` |
| `npm run store:screenshots` | Play screenshots (1080×2160) from emulator captures in `evidence/android/` |
| `node scripts/well-known.mjs` | writes `public/.well-known/assetlinks.json` + `apple-app-site-association` (needs `ADA_ANDROID_CERT_SHA256`, `ADA_APPLE_TEAM_ID`) |

CI: `.github/workflows/mobile.yml` builds both apps on every change under `mobile/` (never signs, never uploads).
Nothing secret is in this folder: keystores and passwords live only on the machine that builds a release.
