#!/usr/bin/env node
/**
 * Start-up animation contract.
 *
 * He asked for the 4-second splash animation (Wardi-Splash-4s) to play when the
 * app opens. It is played natively, over the WebView, because a web route
 * cannot paint before the bundle is parsed and would show the blank window
 * first. These checks pin the properties that make that safe, since the native
 * surface itself cannot be exercised in this harness:
 *
 * - the launch window is the video's own dark colour, so no white/teal frame
 * - the bundled video is silent and small enough for a mid-range cold start
 * - it runs on a cold start only, never on a warm resume
 * - the hand-off waits for the page, with a hard cap so it cannot stall
 * - no new permission was added to make this work
 */
import { existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
const ANDROID = "android/app/src/main";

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

const styles = read(`${ANDROID}/res/values/styles.xml`);
const launchDrawable = read(`${ANDROID}/res/drawable/splash_launch.xml`);
const activity = read(`${ANDROID}/java/com/wardi/app/MainActivity.java`);
const overlay = read(`${ANDROID}/java/com/wardi/app/SplashVideoOverlay.java`);
const manifest = read(`${ANDROID}/AndroidManifest.xml`);

check("S1: the launch window is the video's dark colour, not the old teal placeholder", () => {
  const theme = styles.slice(styles.indexOf("AppTheme.NoActionBarLaunch"));
  assert.match(theme, /@drawable\/splash_launch/, "the launch theme must use the splash colour");
  assert.match(theme, /name="android:windowBackground">@drawable\/splash_launch/,
    "the window background is what the user sees before the activity draws");
  assert.doesNotMatch(theme, /@drawable\/splash</, "the teal Capacitor vector must be gone");
  assert.match(launchDrawable, /#06100D/, "the colour must match the video's first frame");
});

check("S2: the bundled video exists, is a real mp4, and is silent", () => {
  const path = join(ROOT, `${ANDROID}/res/raw/splash_video.mp4`);
  assert.ok(existsSync(path), "res/raw/splash_video.mp4 must ship in the APK");
  const bytes = readFileSync(path);
  assert.equal(bytes.subarray(4, 8).toString("latin1"), "ftyp", "must be an mp4 container");
  // A silent encode has no audio sample description and no sound handler.
  assert.ok(!bytes.includes(Buffer.from("mp4a")), "the splash must carry no audio track");
  assert.ok(!bytes.includes(Buffer.from("soun")), "no sound handler means nothing can play a launch sound");
  assert.ok(bytes.length < 3 * 1024 * 1024, `splash video is ${bytes.length} bytes; keep it small for cold start`);
});

check("S3: it plays on a cold start only", () => {
  assert.match(activity, /SplashVideoOverlay\.showOnce\(this, savedInstanceState == null\)/,
    "the activity must pass whether this launch is a cold start");
  assert.match(overlay, /playedThisProcess/, "one process plays it once");
  assert.match(overlay, /if \(!coldStart \|\| playedThisProcess\) return null/,
    "a warm resume must not replay the animation");
});

check("S4: the hand-off waits for the page and cannot stall the start", () => {
  assert.match(overlay, /document\.readyState/, "the overlay must ask the page whether it is ready");
  assert.match(overlay, /setOnCompletionListener\(mp -> waitForWebViewThenDismiss\(\)\)/,
    "the video finishing is one half of the hand-off");
  assert.match(overlay, /MAX_HOLD_MS/, "a hard cap must release the overlay regardless");
  assert.match(overlay, /setOnErrorListener/, "a broken video must not hold the app hostage");
});

check("S5: the animation sits above the app and swallows taps while it runs", () => {
  assert.match(overlay, /findViewById\(android\.R\.id\.content\)/,
    "it must be attached to the activity's content view, above the WebView");
  assert.match(overlay, /setClickable\(true\)/, "taps during the animation must not reach the app");
  assert.match(overlay, /animate\(\)[\s\S]{0,80}alpha\(0f\)/, "it must fade out rather than cut");
});

check("S6: no new permission was added for the splash", () => {
  const perms = [...manifest.matchAll(/uses-permission android:name="([^"]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(perms, [
    "android.permission.INTERNET",
    "android.permission.RECEIVE_BOOT_COMPLETED",
    "android.permission.VIBRATE",
  ], "the permission set must stay exactly as it was");
});

console.log(`\nsplash: ${passed}/${passed + failed} checks passed`);
process.exit(failed === 0 ? 0 : 1);
