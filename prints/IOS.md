# Baller Prints on iPhone

The iPhone app is the same pages as the website and the Android app. GitHub
Pages stays the copy for a PC or a phone browser:

https://furgersonjosh-afk.github.io/buildworld/prints/

Xcode project: `prints/ios`. Bundle id `com.furgerson.ballerprints`. Display
name **Baller Prints**. Deployment target iOS 16.

Printing uses the same native HTTP path as Android (`CapacitorHttp`), so the
WebView does not block `http://` to the Tina2 Plus. iOS only allows that for
the local network:

- `NSLocalNetworkUsageDescription` — the system asks before the app talks to
  the printer. Tap Allow.
- `NSAppTransportSecurity` / `NSAllowsLocalNetworking` — cleartext is allowed
  to local addresses only, not to the public internet.

**Find printer** walks IP addresses on the subnet (for example `192.168.1.1`
through `.254`). It does not use Bonjour, so `NSBonjourServices` is not set.

The page origin inside the iPhone app is `capacitor://localhost` (WKWebView
cannot use `https` for the local app). Coach 7 and idea pictures are sent with
native HTTP, which does not do a browser CORS check. The website and Android
(`https://localhost`) still use normal `fetch`. Android is already allowed by
`jax-buildworld-ai`. No change was made to the `build-world` Vercel project.

If you would rather let the iPhone WebView call the AI itself, add this origin
in `jax-buildworld-ai` `api/_lib.js` `corsHeaders`, next to the localhost test:

```js
const allowCapacitor = origin === "capacitor://localhost";
```

and include `allowCapacitor` in the condition that chooses the
`Access-Control-Allow-Origin` value. Do not accept an arbitrary client origin.

The layout already uses `viewport-fit=cover` and `env(safe-area-inset-*)`, and
the iOS web view is set to `contentInset: never` so those insets are not
applied twice. The keyboard plugin resizes the web view while Coach 7 is open.
The status bar text is light so it shows on the red header.

## What a Mac build checks

`.github/workflows/baller-ios.yml` runs on a GitHub macOS runner. It syncs the
web assets and compiles an unsigned iOS Simulator build
(`CODE_SIGNING_ALLOWED=NO`). That proves the project compiles. It does not
produce an app you can install on a phone.

This environment is Linux, so that compile has to happen on the Mac runner.

## What Josh needs for TestFlight

1. An Apple Developer Program membership (the paid team, not a personal free
   provisioning profile). Note the Team ID.
2. In App Store Connect, create an app with bundle id
   `com.furgerson.ballerprints`, name Baller Prints, SKU whatever you like.
3. In the Apple Developer certificates page, create an **Apple Distribution**
   certificate and export it as a `.p12` with a password.
4. Create an **App Store** provisioning profile for
   `com.furgerson.ballerprints` that uses that certificate. Download the
   `.mobileprovision` file.
5. Create an App Store Connect API key (Users and Access → Integrations).
   Download the `.p8` once. Note the Key ID and Issuer ID.
6. Add these GitHub Actions secrets on `furgersonjosh-afk/buildworld` (do not
   commit the files):

   - `APPLE_TEAM_ID`
   - `BUILD_CERTIFICATE_BASE64` — `base64 -i Certificates.p12 | pbcopy` on a Mac, or `base64 -w0 Certificates.p12` on Linux
   - `P12_PASSWORD`
   - `BUILD_PROVISION_PROFILE_BASE64` — same for the `.mobileprovision`
   - `ASC_KEY_ID`
   - `ASC_ISSUER_ID`
   - `ASC_PRIVATE_KEY` — contents of the `.p8`

7. On a Mac, from `prints/` after `npm ci` and `npm run ios` sync:

```bash
cd ios/App
xcodebuild \
  -project App.xcodeproj \
  -scheme App \
  -configuration Release \
  -destination "generic/platform=iOS" \
  -archivePath "$PWD/build/BallerPrints.xcarchive" \
  DEVELOPMENT_TEAM="$APPLE_TEAM_ID" \
  CODE_SIGN_STYLE=Manual \
  CODE_SIGN_IDENTITY="Apple Distribution" \
  PROVISIONING_PROFILE_SPECIFIER="Baller Prints App Store" \
  archive
```

Export an IPA with an `ExportOptions.plist` whose method is `app-store-connect`,
then upload:

```bash
xcrun altool --upload-app -f BallerPrints.ipa -t ios \
  --apiKey "$ASC_KEY_ID" --apiIssuer "$ASC_ISSUER_ID"
```

Or use Fastlane `pilot` with the same API key. After the build appears in
TestFlight, add Josh's Apple ID as an internal tester. The first upload also
needs the export-compliance answer; `ITSAppUsesNonExemptEncryption` is already
false because the app only uses ordinary HTTPS.

Nothing here submits to the App Store or TestFlight. There is no iOS signing
secret in this repo.
