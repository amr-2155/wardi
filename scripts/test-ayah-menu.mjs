#!/usr/bin/env node
/**
 * Ayah actions menu contract.
 *
 * Tapping a verse in the text-based chapter reader opens AyahActionsSheet, a
 * bottom sheet whose every action reuses an existing engine. Static analysis
 * by design, like the rest of this suite: the point is to catch a regression
 * in the source, not to re-implement the menu.
 *
 * Honesty rules enforced here, because a menu is where fake actions breed:
 * - the verse shown must resolve through quran.getAyah (no invented ref)
 * - translation has NO dataset backing, so no translation row may exist
 * - similar ayahs render only from verified relations (getRelated)
 * - tafsir prefers reviewed entries, then the pinned published edition, with
 *   an honest empty state and a lazy load gated on an actual ayah tap
 * - MushafReader exposes no ayah tap surface (image pages carry no ayah
 *   coordinates); byte-identity is owned solely by test-w2.mjs C6
 */
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

let passed = 0;
let failed = 0;

function check(name, fn) {
  try {
    fn();
    console.log(`PASS ${name}`);
    passed += 1;
  } catch (err) {
    console.log(`FAIL ${name}\n      ${err.message.split("\n")[0]}`);
    failed += 1;
  }
}

const SHEET = "src/components/views/AyahActionsSheet.tsx";
/* 2026-12-28: QuranReader.tsx was folded into MushafReader.tsx (the mushaf
   reader is now the only reader), so the menu is pinned where it lives. */
const READER = "src/components/views/MushafReader.tsx";
const LOCALE = "src/lib/locale.ts";

/* ---- wiring: tap opens the sheet with the tapped verse ---- */

check("M1: the sheet component exists and is a client module", () => {
  assert.ok(existsSync(join(ROOT, SHEET)), `${SHEET} must exist`);
  assert.match(read(SHEET), /^"use client"/m, "must carry the use client directive");
});

check("M2: holding a verse opens the sheet with that verse ref", () => {
  const src = read(READER);
  assert.match(src, /import \{ AyahActionsSheet \}/, "reader must import the sheet");
  assert.match(src, /setTapAyah\(ref\)/, "the hold must arm the sheet with the verse ref");
  assert.match(
    src,
    /<AyahActionsSheet[\s\S]*?ayahRef=\{tapAyah\}/,
    "the sheet must receive the armed ref"
  );
  assert.match(src, /onClose=\{\(\) => setTapAyah\(null\)\}/, "closing must disarm the ref");
});

check("M3: the verse shown resolves through the dataset, never invented", () => {
  const src = read(SHEET);
  assert.match(src, /quran\.getAyah\(ayahRef\)/, "must resolve via quran.getAyah");
  assert.match(src, /resolved\.chapter\.name/, "header must come from the resolved chapter");
  assert.match(src, /resolved\.verse\.number/, "header must come from the resolved verse");
  assert.match(src, /ayah\.notFound/, "an unresolvable ref must say so, not render garbage");
});

check("M2b: press-and-hold opens the menu, and a gesture cannot steal it", () => {
  const src = read(READER);
  assert.match(src, /LONG_PRESS_MS\s*=\s*\d{3,}/, "a real long-press threshold must exist");
  assert.match(src, /onPointerDown/, "a hold timer must start on pointer down");
  assert.match(src, /setTimeout\([\s\S]{0,900}?setTapAyah\(ref\)/, "the hold must open the menu");
  assert.match(src, /const clearLongPress = useCallback/, "the hold timer must be cancellable");
  assert.match(src, /clearLongPress\(\)/, "movement or a second finger must cancel the hold");
  assert.match(src, /useEffect\(\(\) => clearLongPress, \[clearLongPress\]\)/, "the timer must be cleared on unmount");
  assert.match(src, /touch-none/, "the platform must not claim the gesture");
  assert.match(src, /select-none/, "the verse must not be text-selectable under the press");
});

/* ---- actions reuse existing engines ---- */

check("M4: listen plays from the tapped ayah on the real audio engine", () => {
  const src = read(SHEET);
  assert.match(
    src,
    /loadSurah\(resolved\.chapter\.id, resolved\.verse\.number\)/,
    "must start the surah at the tapped ayah"
  );
  assert.match(src, /audio\.actions\.play\(\)/, "must play through the provider");
  assert.match(src, /audio\.actions\.pause\(\)/, "must offer pause while playing this ayah");
  assert.match(src, /audio\.error/, "engine errors must surface, not vanish");
  assert.match(src, /ReciterSheet/, "a missing reciter must open the shared picker");
});

check("M5: bookmark, copy and share reuse the AyahView handlers", () => {
  const src = read(SHEET);
  assert.match(src, /AyahActionBar/, "must reuse the shared action bar");
  assert.match(src, /quran\.toggleBookmark\(ayahRef\)/, "bookmark must hit the real store");
  assert.match(src, /quran\.isBookmarked\(ayahRef\)/, "bookmark state must read the real store");
  assert.match(src, /navigator\.clipboard\.writeText\(resolved\.verse\.text\)/, "copy must take the resolved text");
  /* 2026-12-18: the share now opens a shape picker (story 9:16 / square 1:1)
     before drawing. The card ladder and the text fallback still run -- they
     live in ShareVerseSheet, which receives `shareAsText` as its fallback --
     so the contract is "share goes through the card ladder", not "the call is
     literally in this file". */
  assert.match(
    src,
    /shareVerseCard\(|ShareVerseSheet/,
    "share must use the card ladder with text fallback"
  );
});

check("M6: tafsir prefers reviewed, then published, with the honest empty state", () => {
  const src = read(SHEET);
  assert.match(src, /quran\.getTafsir\(ayahRef\)/, "must read the curated store");
  assert.match(src, /TafsirSections/, "must reuse the tafsir renderer with its source credit");
  assert.match(
    src,
    /buildTafsirModel\(ayahRef, quran\.dataset, publishedSource\.entries\)/,
    "must layer reviewed entries above the pinned published edition"
  );
  assert.match(
    src,
    /usePublishedTafsirSource\(Boolean\(ayahRef\), ayahRef\)/,
    "the 2.9 MB pack must load only when an ayah is actually open"
  );
  assert.match(src, /tadabbur\.noTafsirTitle/, "a missing entry must say so, never invent tafsir");
});

check("M7: similar ayahs render only from verified relations", () => {
  const src = read(SHEET);
  assert.match(src, /quran\.getRelated\(ayahRef\)/, "must read the verified relations");
  assert.match(src, /related\.relatedAyahs\.length > 0/, "the section must hide when no data exists");
  assert.match(src, /RelatedItem/, "must reuse the related-ayah row");
});

check("M8: no translation action exists without translation data", () => {
  const src = read(SHEET);
  const hits = [...src.matchAll(/\bt\(\s*"([^"]*translat[^"]*)"/gi)].map((m) => m[1]);
  assert.equal(hits.length, 0, `translation rows without data: ${hits.join(", ")}`);
});

check("M9: no per-ayah notes system is duplicated", () => {
  const src = read(SHEET);
  assert.doesNotMatch(src, /journal|Journal/, "daily tadabbur owns notes; the sheet must not fork it");
  assert.doesNotMatch(src, /localStorage\.setItem/, "the sheet persists nothing of its own");
});

/* ---- dialog contract (shared Sheet carries the tested guarantees) ---- */

check("M10: the menu is a real dialog with a close path", () => {
  const src = read(SHEET);
  assert.match(src, /<Sheet open onClose/, "must use the shared accessible Sheet");
  assert.match(src, /onOpenAyah\(ayahRef\)/, "the full view stays one tap away");
  assert.match(src, /ayahMenu\.openDetails/, "the full-view action must be labelled");
});

/* ---- i18n: every static key in the new/retouched files resolves ---- */

function localeHas(key, dict) {
  const start = dict === "ar" ? 0 : read(LOCALE).indexOf("const EN:");
  const block = read(LOCALE).slice(start);
  return block.includes(`"${key}"`);
}

check("M11: every static t() key in the sheet and reader resolves in both languages", () => {
  const keys = new Set();
  for (const rel of [SHEET, READER]) {
    for (const m of read(rel).matchAll(/\bt\(\s*"([\w.]+)"/g)) keys.add(m[1]);
  }
  assert.ok(keys.size > 10, `expected a real key set, found ${keys.size}`);
  const missing = [...keys].filter((k) => !localeHas(k, "ar") || !localeHas(k, "en"));
  assert.equal(missing.length, 0, `unresolved keys: ${missing.join(", ")}`);
});

/* ---- frozen ground the menu must not move ---- */

check("M12: the long-press resolves through the bundled coordinate map, never a guess", () => {
  /* Round 31 replaced the old premise of this check ("image pages have no ayah
     to tap"): the pages are still raster, but public/quran/ayah-map.json now
     carries calibrated per-ayah rectangles for all 604 of them, so a press CAN
     name its ayah. Round 32 (Amr, 2026-12-03) moved picking to the long-press:
     a single tap anywhere toggles the tools bar, and holding a finger on the
     page resolves the ayah under it through the map and opens that one ayah;
     empty paper falls back to the page's ayah list. What this test protects is
     the honesty of that path: the press must ask the map and open the single
     ayah the map returns, and the single tap must never pick an ayah. */
  const src = read("src/components/views/MushafReader.tsx");
  assert.ok(src.length > 100_000, "the reader source looks truncated");
  assert.match(src, /ayahAt\(peekAyahMap\(\)/, "the press must resolve through the ayah map");
  const lp = src.slice(src.indexOf("const armLongPress = useCallback("));
  const lpBody = lp.slice(0, lp.indexOf("}, [clearLongPress, markAyah]"));
  assert.match(
    lpBody,
    /if \(ref\) \{\s*setTapAyah\(ref\);/,
    "a resolved long-press opens exactly one ayah"
  );
  assert.match(
    lpBody,
    /\} else \{\s*setAyahsOpen\(true\);/,
    "a long-press on empty paper falls back to the page's ayah list"
  );
  const st = src.slice(src.indexOf("const onSingleTap = useCallback("));
  const stBody = st.slice(0, st.indexOf("}, [chrome, hideChrome, showChrome]"));
  assert.doesNotMatch(stBody, /ayahAt|setTapAyah/, "a single tap must never pick an ayah");
  assert.ok(
    !/setTapAyah\([^)]*\.map\(/.test(src),
    "a press must never open a list of ayahs"
  );
});

check("M12c: the printed ayah is highlighted, and the recitation highlight is the map's", () => {
  /* The map is not only for taps: the page lights up the ayah whose sheet is
     open, and the ayah being recited right now when it sits on this page. Both
     must come from the same rectangles, never from a guess. */
  const src = read("src/components/views/MushafReader.tsx");
  assert.match(src, /rectsFor\(ayahMap, page, highlightRef\)/, "the highlight must come from the map");
  assert.match(src, /audio\.currentTrack\?\.ayah/, "the recited ayah must drive the highlight");
  assert.match(src, /pageAyahRefs\.includes\(recitedRef\)/, "only an ayah printed on this page may be lit");
  assert.match(src, /tapAyah \?\?/, "the open sheet's ayah takes precedence over the recitation");
});

check("M12b: the bundled tap map covers every page and every ayah, inside the page", () => {
  const map = JSON.parse(read("public/quran/ayah-map.json")).pages;
  const pages = Object.keys(map);
  assert.equal(pages.length, 604, "the map must cover all 604 pages");
  let ayahs = 0;
  for (const [page, list] of Object.entries(map)) {
    assert.ok(list.length > 0, `page ${page} has no ayahs`);
    for (const e of list) {
      assert.ok(e.s >= 1 && e.s <= 114, `page ${page}: bad surah ${e.s}`);
      assert.ok(e.a >= 1, `page ${page}: bad ayah ${e.a}`);
      assert.ok(e.r.length > 0, `page ${page} ${e.s}:${e.a} has no rectangle`);
      for (const [x0, y0, x1, y1] of e.r) {
        assert.ok(x0 >= 0 && x1 <= 1 && y0 >= 0 && y1 <= 1, `page ${page} ${e.s}:${e.a} leaves the page`);
        assert.ok(x1 > x0 && y1 > y0, `page ${page} ${e.s}:${e.a} has an empty rectangle`);
      }
      ayahs++;
    }
  }
  /* An ayah that runs over a page break is printed on both pages, so a few
     refs legitimately appear twice; what matters is that every ayah of the
     Quran is reachable and nothing outside it is. */
  const refs = new Set();
  for (const list of Object.values(map)) for (const e of list) refs.add(`${e.s}:${e.a}`);
  assert.equal(refs.size, 6236, `the map must reach every ayah: found ${refs.size}`);
  assert.ok(ayahs >= refs.size, "an entry was lost");
});

/* ---- guard against a vacuous suite ---- */

check("M13: the sources under test were really read", () => {
  assert.ok(read(SHEET).length > 2000, "the sheet file looks empty");
  assert.ok(read(READER).includes("AyahActionsSheet"), "the reader must reference the sheet");
});

check("M14: the full ayah screen offers the same recitation control", () => {
  const src = read("src/components/views/Ayah.tsx");
  assert.match(src, /useAudioPlayer\(\)/, "the ayah screen must reuse the audio provider");
  assert.match(
    src,
    /loadSurah\(chapter\.id, verse\.number\)/,
    "recitation must start at the opened ayah"
  );
  assert.match(src, /audio\.actions\.play\(\)/, "play must go through the provider");
  assert.match(src, /audio\.actions\.pause\(\)/, "the same control must pause");
  assert.match(src, /ReciterSheet/, "a missing reciter must open the shared picker");
  assert.match(src, /audio\.error/, "engine errors must surface, not vanish");
});

check("M15: a cold player never disables the listen button", () => {
  /* useAudio reports isLoading for BOTH "idle" and "loading". Keying the
     button off isLoading left every fresh reader stuck on "loading recitation"
     with no way to open the reciter picker. */
  for (const file of [
    SHEET,
    "src/components/views/Ayah.tsx",
    "src/components/TadabburSheet.tsx",
  ]) {
    const src = read(file);
    assert.doesNotMatch(src, /audio\.player\.isLoading/, file);
    assert.match(src, /audio\.player\.state === "loading"/, file);
  }
});

check("M16: play() cannot miss a track loaded in the same async action", () => {
  /* loadSurah() sets currentTrack, then the caller's await continuation calls
     play() before React has re-rendered. A render-time closure saw null and
     returned early, so the control looked right but never produced audio. */
  const src = read("src/components/providers/AudioProvider.tsx");
  assert.match(src, /currentTrackRef = useRef<AudioTrack \| null>\(null\)/);
  assert.match(src, /currentTrackRef\.current = track/);
  assert.match(src, /setTrack\(firstTrack\)/);
  assert.match(
    src,
    /const playCb = useCallback\(\(\) => \{[\s\S]{0,240}currentTrackRef\.current/
  );
  assert.doesNotMatch(
    src,
    /const playCb = useCallback\(\(\) => \{\s*if \(!currentTrack\) return;/
  );
});

check("M17: a mushaf tafsir deep link reaches the ayah screen", () => {
  /* The mushaf view used to be checked before quranRoute, so the "full tafsir"
     CTA set the route but kept rendering the reader. */
  const src = read("src/app/page.tsx");
  assert.match(src, /const renderQuranRoute = \(\) => \{/);
  const routeRenderer = src.slice(src.indexOf("const renderQuranRoute"));
  assert.match(routeRenderer, /quranRoute\?\.mode === "ayah"/);
  assert.match(routeRenderer, /<AyahView\b/);

  const mushaf = src.slice(
    src.indexOf('if (view === "mushaf")'),
    src.indexOf('if (view === "prayer")')
  );
  assert.ok(mushaf.length > 0, "the mushaf branch must exist");
  assert.match(mushaf, /const routed = renderQuranRoute\(\);/);
  assert.match(mushaf, /if \(routed\) return routed;/);
  assert.ok(
    mushaf.indexOf("if (routed) return routed;") < mushaf.indexOf("<MushafReaderView"),
    "the route must win before the reader is rendered"
  );
});

check("M18: the resume point is the exact ayah, not just its page", () => {
  /* "Continue from here" used to reopen the right page and leave him to find
     his line. The tapped ayah is now written into the reading session, named
     on the resume card, and highlighted again when that page reopens. */
  const reader = read("src/components/views/MushafReader.tsx");
  assert.match(
    reader,
    /const markAyah = useCallback\([\s\S]{0,260}?patchSession\(\{ lastAyah: ref, lastAyahPage: target \}\)/,
    "a tapped ayah must be written into the session with its page"
  );
  assert.match(
    reader,
    /setTapAyah\(ref\);\s*if \(pageRef\.current !== null\) markAyah\(pageRef\.current, ref\)/,
    "the long-press path must record the ayah it opened"
  );
  assert.match(
    reader,
    /session\.lastAyahPage === page \? session\.lastAyah : null/,
    "reopening that page must highlight the saved ayah"
  );
  /* The resume card that used to name the verse is gone (Amr, 2026-12-07:
     the reader must open on the page he stopped at, not on the ward's first
     page behind a card). The ayah itself is still the resume point: it is
     written with its page and highlighted again when that page reopens, which
     the two assertions above cover. What this one pins is that the start-page
     card never comes back. */
  assert.doesNotMatch(
    reader,
    /setShowResume\(true\)/,
    "the reader must never fall back to a start-page resume card"
  );
  const session = read("src/lib/quran/mushafSession.ts");
  assert.match(session, /lastAyah: string \| null;/, "the session type must carry the ayah");
  assert.match(session, /sanitizeAyahRef\(parsed\.lastAyah\)/, "a stored ref must be validated");
});

check("M19: at reading zoom the recitation keeps its ayah on screen", () => {
  /* The page already turned to follow the recitation, but at zoom the ayah
     could still sit off-screen. It must be brought back from the recited
     ayah's own rectangles (never the open sheet's), and a follow page turn
     must keep the zoom instead of dropping back to fit. */
  const reader = read("src/components/views/MushafReader.tsx");
  assert.match(
    reader,
    /const recitedRects = useMemo\([\s\S]{0,200}?rectsFor\(ayahMap, page, recitedRef\)/,
    "the follow pan must use the recited ayah's rectangles"
  );
  assert.match(
    reader,
    /if \(view\.scale <= 1\.02\) return;/,
    "at fit zoom the whole page is visible, so no pan is needed"
  );
  assert.match(
    reader,
    /if \(yInView > area\.h \* 0\.24 && yInView < area\.h \* 0\.76\) return;/,
    "the pan must leave an ayah that is already in the middle band alone"
  );
  assert.match(reader, /applyViewRaw\(next, true\);/, "the follow pan is a view change only");
  assert.match(
    reader,
    /goTo\(p, undefined, false, null, viewRef\.current\.scale > 1\.02\)/,
    "a follow page turn must keep the reading zoom"
  );
  assert.match(
    reader,
    /if \(keepZoom\) skipResetRef\.current = true;/,
    "the page-settle effect must honour the kept zoom"
  );
});

check("M20: the backup can leave the phone through the share sheet", () => {
  /* "Share the backup on Drive or WhatsApp" is Android's own chooser over the
     exported JSON: not a second export format, and not a claim of success when
     the sheet never opened. */
  const js = read("src/lib/nativeBackup.ts");
  assert.match(
    js,
    /share: \(options: \{ name: string; data: string \}\)/,
    "the bridge must expose share"
  );
  assert.match(js, /export async function shareBackupNatively/, "a share entry point must exist");
  assert.match(js, /return result\?\.shared === true;/, "only a real chooser counts as shared");

  const plugin = read("android/app/src/main/java/com/wardi/app/WardiBackupPlugin.java");
  assert.match(
    plugin,
    /@PluginMethod\s*public void share\(PluginCall call\)/,
    "the plugin must implement share"
  );
  assert.match(plugin, /Intent\.ACTION_SEND/, "sharing must use the system send intent");
  assert.match(plugin, /FileProvider\.getUriForFile/, "the file must go out through the FileProvider");
  assert.match(
    plugin,
    /FLAG_GRANT_READ_URI_PERMISSION/,
    "the receiving app needs read access to that one file"
  );
  assert.match(
    plugin,
    /new File\(getContext\(\)\.getCacheDir\(\), "backups"\)/,
    "the shared copy belongs in the cache, not in a second permanent file"
  );

  const settings = read("src/components/views/Settings.tsx");
  assert.match(settings, /await shareBackupNatively\(name, data\.exportJSON\(\)\)/);
  assert.match(
    settings,
    /setShareStatus\(ok \? "opened" : "failed"\)/,
    "a failed share must say so instead of looking done"
  );
});

console.log(`\nAyah menu: ${passed}/${passed + failed} passed`);
if (failed) {
  console.log(`${failed} failure(s)`);
  process.exit(1);
}
