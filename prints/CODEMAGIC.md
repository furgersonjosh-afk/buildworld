# Building Baller Prints with Codemagic

Signed builds run from `codemagic.yaml` at the root of this repo. The setup
matches BioMap (`github.com/furgersonjosh-afk/Biomap`): personal-plan
`mac_mini_m2` machines, and the team App Store Connect integration named
`Codemagic`. Apple Team ID `4Z22JF2J3S` (Josh Furgerson, individual account).

A normal push to Build World does not start a build. In Codemagic, open the
app and choose **Start new build**, or push a tag:

```bash
git tag ballerprints-v1.0.0
git push origin ballerprints-v1.0.0
```

| Workflow | When it runs | What it makes |
| --- | --- | --- |
| Baller Prints iOS | tag `ballerprints-v*`, or Start build | Signed IPA, uploaded to TestFlight |
| Baller Prints Android | tag `ballerprints-v*`, or Start build | Signed release APK and AAB |
| Baller Prints Android debug | Start build only | Debug APK, no keystore |

Node 24 is required because this app uses Capacitor CLI 9. BioMap stays on
Node 22 for Capacitor 8.

## 1. Add buildworld in Codemagic

1. Install or update the Codemagic GitHub App so it can see `furgersonjosh-afk/buildworld`.
2. In Codemagic, add that repository as an application and choose the **codemagic.yaml** configuration.
3. In the app settings, create the webhook (the button under Webhooks) so a `ballerprints-v*` tag can start the iOS and Android release workflows.
4. Confirm the three workflows are listed. They only build `prints/` plus `prints/android` and `prints/ios`.

## 2. App Store Connect app record

The API key is already the team integration named `Codemagic`. Do not create a second key for this app.

1. In App Store Connect, create an app with bundle id `com.furgerson.ballerprints` and name Baller Prints. The first TestFlight upload needs this record to exist.
2. Create a TestFlight group and add the testers. The yaml does not set `beta_groups`, so Codemagic will not email every tester on each build. Add testers to the group in App Store Connect. An internal group that has access to all builds receives the build after Apple finishes processing it.
3. The iOS workflow fetches or creates the App Store profile for that bundle id (`app-store-connect fetch-signing-files --create`) and publishes with `submit_to_testflight: true`. It does not submit for App Store review.

If Apple refuses a new distribution certificate because the team already has the maximum, use the certificate Codemagic already generated for BioMap. Do not commit the `.p8` or any `.p12`.

## 3. Android keystore group

This is a new group. Do not point it at BioMap's `google_credentials` group, and do not add the Play service account. There is no Play Store publishing.

1. Create a keystore and keep a private copy. Codemagic cannot return the file later.

```bash
keytool -genkeypair -v \
  -keystore baller-prints.keystore \
  -alias ballerprints \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -dname "CN=Baller Prints, OU=Family, O=Furgerson, C=US"
```

2. In the Codemagic app (or team) environment variables, create a group named `ballerprints_keystore` with:

   - `CM_KEYSTORE` — the keystore file, or its base64 text. Mark it secret.
   - `CM_KEYSTORE_PASSWORD`
   - `CM_KEY_ALIAS` — `ballerprints`, unless you chose another alias
   - `CM_KEY_PASSWORD`

3. The Android release workflow builds a signed APK and an AAB and stores both as Codemagic artifacts. Download the APK from the build page and sideload it. Steps are in `ANDROID.md`.

## 4. Debug APK without those secrets

**Baller Prints Android debug** does not load `ballerprints_keystore`. Start it from the Codemagic UI. It runs `assembleDebug` and leaves `baller-prints-debug.apk` on the build page. It does not run on a version tag, so a tag does not spend a third Mac build.

A debug install will not update an app that was installed from the release APK. Use the release APK on the Fire tablet once the keystore group exists.

Optional: add a secret `GITHUB_TOKEN` (Contents write on this repo) in Codemagic, in a group the Android release workflow can see, if you want that workflow's `gh release` step to attach the signed APK to the `ballerprints-v*` GitHub Release. Without the token the build still succeeds and the APK stays on the Codemagic build page. Do not put the token in git.
