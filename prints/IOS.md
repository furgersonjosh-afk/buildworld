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

## TestFlight

Signed builds and the TestFlight upload run in Codemagic, not GitHub Actions.
The workflow is `baller-prints-ios` in the root `codemagic.yaml`. It uses the
App Store Connect API key integration (placeholder name
`BIOMAP_APP_STORE_CONNECT`) and automatic signing, then sets
`submit_to_testflight: true`. It does not submit the app for App Store review.

Setup is in `CODEMAGIC.md`: add this repo in Codemagic, connect the same
Apple team used for BioMap, create the App Store Connect app record for
`com.furgerson.ballerprints`, and replace `YOUR_APPLE_TEAM_ID` in
`codemagic.yaml`. No Apple secret is stored in git.

`ITSAppUsesNonExemptEncryption` is already false because the app only uses
ordinary HTTPS.
