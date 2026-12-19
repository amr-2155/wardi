// The start-up animation: a bundled clip that covers the screen, stays muted,
// and adds no permission. Run with `node scripts/test-splash.mjs`.
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
let passed = 0;
let failed = 0;
function check(name, fn) {
  try {
    fn();
    passed++;
    console.log(`PASS ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}\n      ${e.message}`);
  }
}

const videoPath = "android/app/src/main/res/raw/splash_video.mp4";
const overlay = "android/app/src/main/java/com/wardi/app/SplashVideoOverlay.java";
const launch = "android/app/src/main/res/drawable/splash_launch.xml";
const styles = "android/app/src/main/res/values/styles.xml";
const activity = "android/app/src/main/java/com/wardi/app/MainActivity.java";

check("S1: the clip ships in res/raw and is a real video file", () => {
  assert.ok(existsSync(join(ROOT, videoPath)), "res/raw/splash_video.mp4 must exist");
  assert.ok(statSync(join(ROOT, videoPath)).size > 1_000_000, "the clip must be the real animation");
  const head = readFileSync(join(ROOT, videoPath)).subarray(4, 8).toString("latin1");
  assert.equal(head, "ftyp", "the file must be an MP4, not a renamed placeholder");
});

check("S2: the clip carries no audio track", () => {
  const buf = readFileSync(join(ROOT, videoPath));
  // 'soun' is the handler type of an audio track inside the moov box.
  assert.equal(buf.includes("soun"), false, "the start-up animation must be video only");
});

check("S3: the launch window is painted in the clip's own background colour", () => {
  const xml = read(launch);
  assert.match(xml, /#06100D/i, "splash_launch.xml must use the video's background colour");
  assert.match(xml, /android:shape="rectangle"/, "it must be a plain rectangle");
  assert.match(read(styles), /@drawable\/splash_launch/, "the launch theme must use that drawable");
});

check("S4: the clip covers the screen instead of fitting inside it", () => {
  const src = read(overlay);
  assert.match(src, /Math\.max\(\s*parentW \/ \(float\) videoW,\s*parentH \/ \(float\) videoH\s*\)/,
    "the scale must be the larger of the two ratios (centre crop)");
  assert.match(src, /setVideoSize\(mp\.getVideoWidth\(\), mp\.getVideoHeight\(\)\)/,
    "the view must learn the clip's real size before measuring");
});

check("S5: the animation is silent", () => {
  const src = read(overlay);
  assert.match(src, /setVolume\(0f, 0f\)/, "the player must be muted even if a track ever ships");
});

check("S6: it plays on a cold start only, once per process", () => {
  assert.match(read(activity), /SplashVideoOverlay\.showOnce\(this, savedInstanceState == null\)/,
    "MainActivity must hand it the cold-start flag");
  const src = read(overlay);
  assert.match(src, /if \(!coldStart \|\| playedThisProcess\) return null;/,
    "a warm resume or a second start must not replay it");
  assert.match(src, /holder\.setClickable\(true\)/, "the overlay must swallow taps while it runs");
});

check("S7: no new permission was added for the splash", () => {
  const manifest = read("android/app/src/main/AndroidManifest.xml");
  const perms = [...manifest.matchAll(/uses-permission android:name="([^"]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(
    perms,
    [
      /* Not for the splash: the auto-silent feature needs Do Not Disturb
         access to change the interruption filter. Listed here so the guard
         still proves the splash itself asked for nothing. */
      "android.permission.ACCESS_NOTIFICATION_POLICY",
      "android.permission.FOREGROUND_SERVICE",
      "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
      "android.permission.INTERNET",
      "android.permission.POST_NOTIFICATIONS",
      "android.permission.RECEIVE_BOOT_COMPLETED",
      "android.permission.USE_EXACT_ALARM",
      "android.permission.VIBRATE",
      "android.permission.WAKE_LOCK",
    ],
    "the splash must not add a permission beyond the app's existing set",
  );
});

console.log(`\nsplash: ${passed}/${passed + failed} checks passed`);
process.exit(failed === 0 ? 0 : 1);
