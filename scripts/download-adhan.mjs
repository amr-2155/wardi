// Downloads the bundled notification adhan into android/app/src/main/res/raw/.
//
// The adhan notification channel's sound must be an Android raw resource:
// channel sounds cannot come from web assets on Android 8+, and a channel's
// sound is immutable once created. The file is large (4 MB), so — like the
// mushaf page images — it is not tracked in git; this script reproduces it
// (run by the APK workflow before `cap sync` / assembleDebug).
//
// Source: the same cdn.aladhan.com clip (Mishary Alafasy, a9.mp3) that is the
// app's default in-app adhan (ADHAN_SOUNDS[0] in src/lib/prayerSettings.ts),
// so the notification sounds like the selection the app ships with.
//
// It also writes public/audio/adhan-alafasy.mp3, the offline fallback the
// in-app (foreground) adhan player retries when the CDN stream cannot load.
//
// Usage: node scripts/download-adhan.mjs
import { createHash } from "node:crypto";
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = join(ROOT, "android", "app", "src", "main", "res", "raw");
const TARGET = join(OUT_DIR, "adhan.mp3");
const WEB_DIR = join(ROOT, "public", "audio");
const WEB_TARGET = join(WEB_DIR, "adhan-alafasy.mp3");
const URL = "https://cdn.aladhan.com/audio/adhans/a9.mp3";
const RETRIES = 3;
// Guard against a truncated or substituted download: the known clip is
// ~4.1 MB / ~257 s. Checked after every (re)download.
const MIN_BYTES = 3_500_000;
const MAX_BYTES = 5_500_000;

mkdirSync(OUT_DIR, { recursive: true });
mkdirSync(WEB_DIR, { recursive: true });

const size = () => {
  try {
    return statSync(TARGET).size;
  } catch {
    return 0;
  }
};

if (size() < MIN_BYTES || size() > MAX_BYTES) {
  let lastError;
  for (let attempt = 1; attempt <= RETRIES; attempt += 1) {
    try {
      const res = await fetch(URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < MIN_BYTES || buf.length > MAX_BYTES) {
        throw new Error(`unexpected size ${buf.length}`);
      }
      // An MP3 starts with an ID3 tag or an MPEG frame sync (0xFF Ex).
      const isMp3 =
        buf.subarray(0, 3).toString("latin1") === "ID3" ||
        (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0);
      if (!isMp3) throw new Error("not an MP3 payload");
      writeFileSync(TARGET, buf);
      writeFileSync(WEB_TARGET, buf);
      console.log(
        `adhan.mp3 + adhan-alafasy.mp3: ${buf.length} bytes, sha256 ${createHash("sha256").update(buf).digest("hex").slice(0, 16)}`
      );
      lastError = null;
      break;
    } catch (err) {
      lastError = err;
      console.warn(`attempt ${attempt} failed: ${err.message}`);
    }
  }
  if (lastError) {
    console.error(`could not download the adhan: ${lastError.message}`);
    process.exit(1);
  }
} else {
  /* The raw resource is the gate's concern; make sure the web fallback copy
     is present too even when the download itself is skipped. */
  try {
    const webSize = statSync(WEB_TARGET).size;
    if (webSize < MIN_BYTES || webSize > MAX_BYTES) throw new Error("bad size");
  } catch {
    const { copyFileSync } = await import("node:fs");
    copyFileSync(TARGET, WEB_TARGET);
    console.log("adhan-alafasy.mp3 restored from res/raw copy");
  }
  console.log(`adhan.mp3 already present (${size()} bytes)`);
}
