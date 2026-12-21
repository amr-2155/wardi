# Wardi New 1.0.13 — build recipe and release notes

Status: **built, unsigned, awaiting signing.** The APK attached to the
`wardi-1.0.13-unsigned` release is the exact build described here. It is not
installable until it is signed with the app's own key (see *Signing*).

## What changed in 1.0.13

Ward plan (Settings → Progress → «خطة الورد»):

- **Ward range**: the daily ward is set as a page range — «من صفحة» / «إلى صفحة» —
  instead of a bare page count. The stored plan is still `currentPage` +
  `baseDailyPages`; the screen just expresses it as a range and shows the length.
- **Ward growth is one choice**: «ثابت» / «كل ختمة» / «كل مدة». The two stored
  flags (`khatmaIncreaseEnabled`, `autoIncrease`) are now set exclusively, so both
  can no longer be on at once. Growth after a khatma is still applied by
  `completeToday` when the khatma closes.
- **Khatma length is saved**: presets 30 / 60 / 90 days plus a custom value, stored
  as `khatmaDays`. The screen shows the daily pace that would finish the remaining
  mushaf in that length, the expected closing date, the days the current pace needs,
  and a button that writes that pace into the ward.

Reader chrome (Mushaf page):

- The footer no longer repeats the page number; it is a thin progress bar only and
  the header is the single source of the page number. Tapping the bar opens the ward
  sheet the old text button opened.
- The dock is balanced (the finish control takes an equal share), the quick-tools
  row is lighter, and the footer is padded off the screen edge — the shorter footer
  gives the page a slightly larger band.

Verification: `npm run typecheck`, `npm run lint` (same pre-existing warnings as
1.0.12), and the full `npm test` harness are green. The frozen-module hash for
`src/components/views/MushafReader.tsx` in `scripts/test-w2.mjs` was re-pinned for
this intended change.

## Identity

| Field | Value |
| --- | --- |
| applicationId | `com.wardi.new` |
| versionCode | `14` |
| versionName | `1.0.13` |
| minSdk / targetSdk | 24 / 36 |
| APK size | 83,410,886 bytes |

## Signing

The update must install over the copy already on the phone, so it has to carry the
same signing key as 1.0.12. The certificate 1.0.12 was signed with:

```
Signer #1 certificate DN: CN=Wardi New, O=Wardi, L=Cairo, C=EG
Signer #1 certificate SHA-256 digest: d6cf2618aaff36834addad360c6d5d8d8bf845be7572f10cef84b978d4654f1e
Signer #1 certificate SHA-1 digest:   313c5cd145f8bf75f357f9e31dcd13212d5edd6e
```

Key material lives in the user's vault (`Wardi New (com.wardi.new) signing keystore`,
alias `wardinew`), never in this repository. `android/app/build.gradle` already
reads `WARDI_KEYSTORE`, `WARDI_STORE_PASSWORD`, `WARDI_KEY_ALIAS`,
`WARDI_KEY_PASSWORD` from the environment; without them Gradle falls back to the
per-machine debug key, which will **not** install over the existing app.

Sign and verify:

```
apksigner sign --ks "$WARDI_KEYSTORE" --ks-key-alias wardinew \
  --ks-pass env:WARDI_STORE_PASSWORD --key-pass env:WARDI_KEY_PASSWORD \
  --out wardi-new-1.0.13.apk app-release-unsigned.apk
apksigner verify --print-certs wardi-new-1.0.13.apk   # must print d6cf2618…
```

## Rebuilding from source

```
git checkout new-app-visual
npm ci
node scripts/download-pages.mjs      # 604 Mushaf pages into public/quran/pages (gitignored)
node scripts/download-adhan.mjs      # adhan/alert audio into android/app/src/main/res/raw (gitignored)
npm run typecheck && npm test
npm run build                        # static export to out/
npx cap sync android
cd android
echo "sdk.dir=$ANDROID_HOME" > local.properties
./gradlew assembleRelease            # -> app/build/outputs/apk/release/app-release-unsigned.apk
```

Toolchain used for this build: JDK 21 (Temurin), Android SDK platform 36 +
build-tools 36.0.0, Gradle 8.14.3 (wrapper), Node 22.
