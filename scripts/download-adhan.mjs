// Downloads the bundled prayer audio into android/app/src/main/res/raw/.
//
// Why a bundled file at all: an Android 8+ notification channel can only take
// its sound from a raw resource, and a channel's sound is immutable once
// created. So the adhan and the pre-adhan alert both need a file inside the
// APK, not a URL.
//
// Licensing (checked, not assumed):
// - Source: "Beautiful adhan.ogg" by Adam-synagda, Wikimedia Commons,
//   https://commons.wikimedia.org/wiki/File:Beautiful_adhan.ogg
// - Dedicated to the public domain under CC0 1.0 (the file page carries the
//   CC0 deed). No attribution is legally required; the app credits it anyway
//   in Settings.
// - This replaces the earlier cdn.aladhan.com clip (Mishary Alafasy), whose
//   reuse terms were never confirmed in writing, so it is no longer bundled.
//
// Outputs (all generated, all gitignored):
// - android/app/src/main/res/raw/adhan.mp3   full adhan, loudness-normalised
// - android/app/src/main/res/raw/alert.mp3   first 16 s, for the pre-adhan alert
// - public/audio/adhan-sheikh.mp3            offline in-app fallback
// - public/audio/alert-sheikh.mp3            foreground alert clip
//
// Usage: node scripts/download-adhan.mjs   (needs ffmpeg on PATH)
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RAW_DIR = join(ROOT, "android", "app", "src", "main", "res", "raw");
const WEB_DIR = join(ROOT, "public", "audio");
const SRC_URL = "https://upload.wikimedia.org/wikipedia/commons/b/b0/Beautiful_adhan.ogg";
const SRC_OGG = join(RAW_DIR, "_adhan-source.ogg");

const FULL = { path: join(RAW_DIR, "adhan.mp3"), min: 1_200_000, max: 2_600_000 };
const ALERT = { path: join(RAW_DIR, "alert.mp3"), min: 120_000, max: 400_000 };
const WEB_FULL = { path: join(WEB_DIR, "adhan-sheikh.mp3"), min: 1_200_000, max: 2_600_000 };
const WEB_ALERT = { path: join(WEB_DIR, "alert-sheikh.mp3"), min: 120_000, max: 400_000 };

// Second voice: "Adhan in Maadi" (Cairo), AhmadAiuby, CC BY 4.0,
// https://freesound.org/people/AhmadAiuby/sounds/645045 — the Egyptian option
// Amr asked for. Only the Freesound preview is downloadable without an account,
// which is what ships; the licence covers reuse with attribution (credited in
// Settings).
const MAADI_SRC = "https://cdn.freesound.org/previews/645/645045_8105512-hq.mp3";
const MAADI_RAW = { path: join(RAW_DIR, "adhan_maadi.mp3"), min: 600_000, max: 1_400_000 };
const MAADI_WEB = { path: join(WEB_DIR, "adhan-maadi.mp3"), min: 600_000, max: 1_400_000 };
const MAADI_TMP = join(RAW_DIR, "_maadi-source.mp3");

// Third sound: the ward reminder chime, synthesised here rather than
// downloaded so it carries no licence at all. Two soft bell tones (A5 + E6),
// 1.8 s, mono -- it is a nudge to read, not a voice.
const CHIME = { path: join(RAW_DIR, "ward_chime.mp3"), min: 8_000, max: 40_000 };

mkdirSync(RAW_DIR, { recursive: true });
mkdirSync(WEB_DIR, { recursive: true });

const ok = (f) => {
  try {
    const n = statSync(f.path).size;
    return n >= f.min && n <= f.max;
  } catch {
    return false;
  }
};

function ffmpeg(args) {
  execFileSync("ffmpeg", ["-hide_banner", "-v", "error", "-y", ...args], {
    stdio: ["ignore", "ignore", "inherit"],
  });
}

if (!ok(MAADI_RAW) || !ok(MAADI_WEB)) {
  if (!existsSync(MAADI_TMP) || statSync(MAADI_TMP).size < 500_000) {
    console.log("downloading the Cairo (Maadi) adhan preview from Freesound");
    const res = await fetch(MAADI_SRC);
    if (!res.ok) throw new Error(`HTTP ${res.status} for the Maadi preview`);
    writeFileSync(MAADI_TMP, Buffer.from(await res.arrayBuffer()));
  }
  ffmpeg(["-i", MAADI_TMP, "-af", "highpass=f=70,loudnorm=I=-18:TP=-2:LRA=9",
    "-c:a", "libmp3lame", "-b:a", "96k", "-ac", "2", MAADI_RAW.path]);
  rmSync(MAADI_TMP, { force: true });
  const { copyFileSync } = await import("node:fs");
  copyFileSync(MAADI_RAW.path, MAADI_WEB.path);
}

if (!ok(CHIME)) {
  ffmpeg(["-f", "lavfi", "-i", "sine=frequency=880:duration=1.5",
    "-f", "lavfi", "-i", "sine=frequency=1318.5:duration=1.5",
    "-filter_complex",
    "[0:a]volume=0.20,afade=t=out:st=0.05:d=1.45[a0];"
      + "[1:a]volume=0.18,adelay=300|300,afade=t=out:st=0.05:d=1.45[a1];"
      + "[a0][a1]amix=inputs=2:normalize=0,afade=t=in:st=0:d=0.01",
    "-c:a", "libmp3lame", "-b:a", "64k", "-ac", "1", CHIME.path]);
}

if (!ok(FULL) || !ok(ALERT) || !ok(WEB_FULL) || !ok(WEB_ALERT)) {
  if (!existsSync(SRC_OGG) || statSync(SRC_OGG).size < 500_000) {
    console.log("downloading the CC0 adhan from Wikimedia Commons");
    const res = await fetch(SRC_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${SRC_URL}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 500_000) throw new Error(`unexpected size ${buf.length}`);
    writeFileSync(SRC_OGG, buf);
  }
  ffmpeg(["-i", SRC_OGG, "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-c:a", "libmp3lame", "-b:a", "96k", "-ac", "2", FULL.path]);
  ffmpeg(["-i", SRC_OGG, "-ss", "0.5", "-t", "16", "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-c:a", "libmp3lame", "-b:a", "96k", "-ac", "1", ALERT.path]);
  rmSync(SRC_OGG, { force: true });
  for (const pair of [[FULL, WEB_FULL], [ALERT, WEB_ALERT]]) {
    const { copyFileSync } = await import("node:fs");
    copyFileSync(pair[0].path, pair[1].path);
  }
}

for (const f of [FULL, ALERT, WEB_FULL, WEB_ALERT, MAADI_RAW, MAADI_WEB, CHIME]) {
  if (!ok(f)) throw new Error(`missing or wrong-sized audio: ${f.path}`);
}
console.log(`adhan.mp3 ${statSync(FULL.path).size} B, alert.mp3 ${statSync(ALERT.path).size} B`);
