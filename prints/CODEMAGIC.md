# Building Baller Prints with Codemagic

Signed Android and iOS builds run in Codemagic, from `codemagic.yaml` at the
root of this repo. A normal push to Build World does not start them. Start a
workflow from the Codemagic UI, or push a tag:

```bash
git tag ballerprints-v1.0.0
git push origin ballerprints-v1.0.0
```

The tag pattern is `ballerprints-v*`.

Three workflows:

| Workflow | What it makes | Secrets |
| --- | --- | --- |
| Baller Prints iOS TestFlight | Signed IPA, uploaded to TestFlight | App Store Connect integration |
| Baller Prints Android release | Signed release APK and AAB | Codemagic keystore |
| Baller Prints Android debug APK | Debug APK, no upload keystore | None for the build |

The debug APK is always a Codemagic artifact. If a `GITHUB_TOKEN` secret is
set on the Codemagic app, a tag build also attaches that APK to the GitHub
Release for the tag.

Nothing in this file or in `codemagic.yaml` is a password, key, or token.

## 1. Add the repo

1. In Codemagic, add the GitHub repository `furgersonjosh-afk/buildworld`.
2. Choose the `codemagic.yaml` configuration (not the Flutter workflow editor).
3. In the app settings, create the webhook so tag pushes can start builds.
4. Confirm the three workflows appear: iOS TestFlight, Android release, and Android debug.

The workflows only build `prints/` and the Capacitor projects in
`prints/android` and `prints/ios`.

## 2. App Store Connect integration (same Apple team as BioMap)

Use the Apple Developer team that already ships BioMap.

1. In App Store Connect, Users and Access → Integrations → App Store Connect API, create a key with **App Manager** access. Download the `.p8` once. Note the Issuer ID and the Key ID.
2. In Codemagic, Team settings → Team integrations → Developer Portal → Manage keys → Add key.
3. Name the key. The yaml placeholder is `BIOMAP_APP_STORE_CONNECT`. Either use that name, or change the `app_store_connect:` value in `codemagic.yaml` to the name you chose. The names must match exactly.
4. Enter the Issuer ID, Key ID, and upload the `.p8`.
5. In App Store Connect, create the app record before the first upload: bundle id `com.furgerson.ballerprints`, name Baller Prints. The first TestFlight build can then be uploaded by Codemagic. Screenshots and the privacy URL can be filled in afterward. This yaml submits to TestFlight only. It does not submit for App Store review.
6. Replace `YOUR_APPLE_TEAM_ID` in `codemagic.yaml` with the 10-character Team ID of that same Apple team (Apple Developer → Membership).

Automatic signing fetches the App Store certificate and the provisioning profile for `com.furgerson.ballerprints` with that API key. If Apple says a distribution certificate already exists and Codemagic cannot create another, fetch the existing certificate into Codemagic Code signing identities, or remove an unused distribution certificate. Apple allows only a few distribution certificates per team.

## 3. Android keystore

1. Create one keystore and keep a private copy. Codemagic cannot give the file back after upload.

```bash
keytool -genkeypair -v \
  -keystore baller-prints.keystore \
  -alias ballerprints \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -dname "CN=Baller Prints, OU=Family, O=Furgerson, C=US"
```

2. Codemagic → Team settings → codemagic.yaml settings → Code signing identities → Android keystores.
3. Upload the file, enter both passwords and the alias, and set the reference name. The yaml placeholder is `baller_prints_keystore`. Use that name, or change `android_signing` in `codemagic.yaml` to match.
4. Do not commit the keystore or `prints/android/keystore.properties`.

The release workflow reads the keystore from Codemagic (`CM_KEYSTORE_PATH` and the matching password variables) and builds a signed APK and AAB. Download the APK from the Codemagic build artifacts and sideload it. Steps are in `ANDROID.md`.

The debug workflow does not use that keystore. `./gradlew assembleDebug` signs with the Android debug key, so it runs before the keystore exists. A debug APK will not update an install that was signed with the release keystore. Use the release APK on the Fire tablet once the keystore is in Codemagic.

## 4. Optional GitHub Release for the debug APK

On the Codemagic app, Environment variables → add a secret named `GITHUB_TOKEN`. The value is a GitHub personal access token that can write Contents on `furgersonjosh-afk/buildworld`. Do not put the token in git.

On a `ballerprints-v*` tag, the debug workflow then runs `gh release create` and uploads `baller-prints-debug.apk`. A manual build skips that step and still leaves the APK on the Codemagic build page. If the token is missing, the build still succeeds and only skips the GitHub Release.
