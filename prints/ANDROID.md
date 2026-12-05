# Baller Prints on Android

The website and the Android app are the same pages. GitHub Pages stays the
copy for PCs and phones:

https://furgersonjosh-afk.github.io/buildworld/prints/

The Android app is for a tablet on the same Wi-Fi as the Entina Tina2 Plus.
It sends the pre-sliced G-code with the printer's OctoPrint-style API
(`POST http://<printer-ip>/api/files/local?print=true`, header `X-Api-Key`).
A normal browser cannot do that from an HTTPS page. If the send fails, the
app still says which file to put on the microSD card.

Package name: `com.furgerson.ballerprints`. App name: Baller Prints.
Minimum Android version: 9 (API 28), which covers Fire OS 7 and 8. There are
no Google Play or Firebase libraries.

## Sideload onto a Fire tablet

1. On the tablet, open **Settings → Security & Privacy → Apps from Unknown Sources** (on some Fire OS versions it is **Settings → Security & Privacy → Apps from Unknown Sources**, then enable it for Silk or for **Files**).
2. Download the APK on the tablet. Use the release asset named `baller-prints-release.apk`.
3. Open the APK and install it. If Fire asks which app may install unknown apps, allow the browser or Files, then tap the APK again.
4. Open **Baller Prints**. Tap the gear, enter the parent PIN (`1234` until you change it).
5. Type the printer's IP address (the same address Cura uses for **Connect OctoPrint**). The usual API key is `123`.
6. Tap **Test connection**. A good result says the printer answered.
7. Optional: **Find printer** checks `192.168.1.x` (or the subnet of the IP you typed) for something that answers `/api/version`.
8. Pick a print and tap **Print — SIUUU!** Stay nearby and do not touch the hot nozzle.

**Printer debug** in those settings is for a grown-up. It lists what the printer answered, without the API key, so the calls can be adjusted after a test on the real machine. The Tina2's API is not a published spec.

Coach 7 and **Draw this idea** use the same `https://jax-buildworld-ai.vercel.app` backend as the website. The Android page is `https://localhost`, which that server already allows. No change to the `build-world` Vercel project.

## Signing

The keystore is not in this public repo.

For a stable signature (so a later APK can update the installed app), create one keystore and add GitHub Actions secrets on `furgersonjosh-afk/buildworld`:

- `BALLER_KEYSTORE_BASE64` — `base64 -w0 baller-prints.keystore`
- `BALLER_STORE_PASSWORD`
- `BALLER_KEY_ALIAS` — for example `ballerprints`
- `BALLER_KEY_PASSWORD`

```bash
keytool -genkeypair -v \
  -keystore baller-prints.keystore \
  -alias ballerprints \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -dname "CN=Baller Prints, OU=Family, O=Furgerson, C=US"
```

Keep that file somewhere private. If the secrets are missing, the Android workflow still builds, but it signs with a new debug-style keystore each run. Those APKs install, and replacing one with the next means uninstalling the old app first.

Local release builds read `prints/android/keystore.properties` (gitignored):

```
storeFile=/absolute/path/baller-prints.keystore
storePassword=...
keyAlias=ballerprints
keyPassword=...
```

Then, from `prints/`:

```bash
npm ci
npm run cap:sync
cd android && ./gradlew assembleDebug assembleRelease
```

Debug APK: `android/app/build/outputs/apk/debug/app-debug.apk`  
Release APK: `android/app/build/outputs/apk/release/app-release.apk`
