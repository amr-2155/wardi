# Release keys

Two apps, two keys. They are never the same key, and one never signs the other.

| App | applicationId | Where it is built | Signing key |
| --- | --- | --- | --- |
| وردي (the real app) | `com.wardi.app` | `main` → `.github/workflows/build-quran-apk.yml` | Actions secret `WARDI_KEYSTORE_B64` (+ `WARDI_STORE_PASSWORD`, `WARDI_KEY_ALIAS`, `WARDI_KEY_PASSWORD`) |
| وردي جديد (preview) | `com.wardi.new` | `feat/reader-fixes-1.0.16` → `.github/workflows/build-new-app.yml` | Actions secret `WARDI_NEW_KEYSTORE_B64` (+ `WARDI_NEW_STORE_PASSWORD`, `WARDI_NEW_KEY_ALIAS`, `WARDI_NEW_KEY_PASSWORD`) |

This repository holds only the *names* of those secrets. No key file is ever
committed, logged, or written to a machine's `/tmp`.

Where the keys actually live:

- **The Vault.** The preview key is stored as two Vault logins — «Wardi New
  (com.wardi.new) signing keystore (file, base64)» and «Wardi New
  (com.wardi.new) keystore password». That copy is what saved it on 28 Dec 2026,
  when a rebuilt environment deleted the working copy from `/tmp`: the key was
  restored from the Vault, re-uploaded to Actions secrets, and the app updated
  in place with no reinstall and no lost data.
- **Actions secrets**, for the builds themselves. The workflow restores the key
  into `$RUNNER_TEMP` for the length of the job and deletes it with the runner.

Preview key fingerprint — the one on Amr's phone. Do not rotate it without him;
a different key cannot install over the installed app:

    D6:CF:26:18:AA:FF:36:83:4A:DD:AD:36:0C:6D:5D:8D:8B:F8:45:BE:75:72:F1:0C:EF:84:B9:78:D4:65:4F:1E

Both workflows prove the signer with `apksigner verify --print-certs`, so a
build signed by the wrong key fails instead of shipping.

`com.wardi.app` and `com.wardi.new` install side by side and share nothing:
different applicationId, different key, different data.
