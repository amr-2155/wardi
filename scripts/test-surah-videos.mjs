/**
 * Per-surah explanation videos (شرح السورة).
 *
 * The button is a link, not content: it opens the video on YouTube itself. What
 * these checks protect is that the list stays honest — every entry is a real
 * video id for a real surah, each one was verified on a recorded date, a surah
 * with no entry produces no button, and the link is handed to the system rather
 * than embedded or reloaded inside the app.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "node_modules", ".cache", "surah-videos-test");
const LIB = join(ROOT, "src", "data", "surahVideos.ts");
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

rmSync(OUT, { recursive: true, force: true });
execFileSync(
  process.execPath,
  [
    join(ROOT, "node_modules", "typescript", "bin", "tsc"),
    LIB,
    "--outDir",
    OUT,
    "--rootDir",
    dirname(LIB),
    "--module",
    "commonjs",
    "--moduleResolution",
    "node",
    "--target",
    "es2019",
    "--esModuleInterop",
    "--skipLibCheck",
    "--types",
    "node",
  ],
  { cwd: ROOT, stdio: "pipe" },
);

const { SURAH_VIDEOS, videoForSurah, watchUrl } = await import(
  pathToFileURL(join(OUT, "surahVideos.js")).href
);

let pass = 0;
const failures = [];
function check(name, fn) {
  try {
    fn();
    pass += 1;
    console.log(`PASS ${name}`);
  } catch (err) {
    failures.push(`${name}: ${err.message}`);
    console.log(`FAIL ${name}`);
    console.log(`     ${err.message}`);
  }
}

check("V1: every entry is a real video id for a real surah", () => {
  assert.ok(SURAH_VIDEOS.length > 0, "the list cannot be empty");
  const surahs = new Set();
  const ids = new Set();
  for (const v of SURAH_VIDEOS) {
    assert.ok(Number.isInteger(v.surah) && v.surah >= 1 && v.surah <= 114, `bad surah ${v.surah}`);
    assert.match(v.videoId, /^[A-Za-z0-9_-]{11}$/, `bad video id ${v.videoId}`);
    assert.ok(!surahs.has(v.surah), `duplicate surah ${v.surah}`);
    assert.ok(!ids.has(v.videoId), `duplicate video ${v.videoId}`);
    surahs.add(v.surah);
    ids.add(v.videoId);
    assert.ok(v.title.trim().length > 0, `surah ${v.surah} has no title`);
    assert.ok(v.channel.trim().length > 0, `surah ${v.surah} has no channel`);
    assert.match(v.views, /^[0-9.]+[KM]?$/, `surah ${v.surah} has no honest view figure`);
    assert.match(v.checkedOn, /^\d{4}-\d{2}-\d{2}$/, `surah ${v.surah} has no check date`);
  }
});

check("V2: a surah without a verified video has no link, never a guess", () => {
  assert.equal(videoForSurah(0), null, "an unknown surah has no entry, so no button");
  assert.equal(videoForSurah(115), null, "an unknown surah has no entry, so no button");
  const first = SURAH_VIDEOS[0];
  assert.equal(videoForSurah(first.surah)?.videoId, first.videoId);
});

check("V2b: all 114 surahs have a video, each id used once", () => {
  for (let n = 1; n <= 114; n++) assert.ok(videoForSurah(n), `surah ${n} has no video`);
  assert.equal(SURAH_VIDEOS.length, 114);
});

check("V3: the watch URL is built from the id, not stored twice", () => {
  const first = SURAH_VIDEOS[0];
  assert.equal(watchUrl(first), `https://www.youtube.com/watch?v=${first.videoId}`);
  assert.ok(!/youtu\.be|embed|iframe/i.test(read("src/data/surahVideos.ts")));
});

check("V4: both readers offer it, and it opens outside the app", () => {
  const reader = read("src/components/views/QuranReader.tsx");
  assert.ok(reader.includes("videoForSurah(chapterId)"), "the surah reader must look up its own video");
  /* 1.5.22: the button opens a sheet with two choices: the YouTube app, or
     YouTube's own embedded player. The external open lives in the sheet. */
  assert.ok(reader.includes("SurahVideoSheet"), "the surah reader must offer the two-choice sheet");
  assert.ok(reader.includes('t("quran.surahVideo")'), "the button must be labelled");
  const sheet = read("src/components/SurahVideoSheet.tsx");
  assert.ok(sheet.includes("openExternal(watchUrl(video))"), "the sheet must open the link externally");
  assert.ok(sheet.includes("quran.videoFailed"), "a failed open must say so");
  /* 1.5.25 (Amr): the in-app YouTube player is gone; the sheet offers YouTube and the audio tafsir. */
  assert.ok(!sheet.includes("youtube-nocookie.com"), "the in-app YouTube player must stay removed");
  assert.ok(!sheet.includes("<iframe"), "no embedded player in the sheet");

  const mushaf = read("src/components/views/MushafReader.tsx");
  assert.ok(mushaf.includes("videoForSurah(first.chapterId)"), "the mushaf must resolve the page's surah");
  assert.ok(mushaf.includes("SurahVideoSheet"), "the mushaf must offer the two-choice sheet");

  const link = read("src/lib/externalLink.ts");
  assert.ok(link.includes("openUrl({ url })"), "the native bridge must be used on device");
  assert.ok(link.includes('parsed.protocol === "https:"'), "only http(s) links may leave the app");
});

check("V5: the native side opens the link with the system, not the WebView", () => {
  const plugin = read("android/app/src/main/java/com/wardi/app/WardiNavigationPlugin.java");
  assert.ok(plugin.includes("Intent.ACTION_VIEW"), "ACTION_VIEW hands the link to YouTube/browser");
  assert.ok(plugin.includes('trimmed.startsWith("https://")'), "non-http(s) URLs are refused");
  assert.ok(!plugin.includes("loadUrl("), "the link must never load inside the app");
});

check("V6: the labels exist in both languages", () => {
  const locale = read("src/lib/locale.ts");
  for (const key of ["quran.surahVideo", "quran.videoBy", "quran.videoFailed"]) {
    const hits = locale.match(new RegExp(`"${key.replace(".", "\\.")}"`, "g")) ?? [];
    assert.equal(hits.length, 2, `${key} must exist in Arabic and English`);
  }
});

check("V7: the data file records how the links were checked", () => {
  const src = read("src/data/surahVideos.ts");
  assert.ok(src.includes("checkedOn"), "each entry carries its verification date");
  assert.ok(/resolves/i.test(src), "the file must state that a dead link is removed, not guessed");
});

console.log(`\nSurah videos: ${pass} passed, ${failures.length} failed`);
if (failures.length) {
  console.error(`\nFailures:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
