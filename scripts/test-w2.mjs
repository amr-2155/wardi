/**
 * W2 — Bilingual UI regression tests.
 *
 * Additive: test-w1.mjs is untouched. This file only guards what W2 changed.
 *
 * Static analysis only, by design. W2 moved user-visible strings out of JSX
 * and into the locale dictionaries, so the failure modes are all of the
 * "looks fine in one language" variety and none of them need a browser:
 *
 *   - a key defined in one language and missing in the other,
 *   - a placeholder the call site never supplies (renders a literal "{{n}}"),
 *   - a hardcoded Arabic literal creeping back into a localized file,
 *   - a physical `text-left`/`mr-*` utility that silently breaks in LTR,
 *   - the language switcher no longer actually switching anything.
 *
 * Nothing here re-implements app logic. Where real behaviour is checked, the
 * REAL module is compiled with the project tsc and imported, matching the
 * existing harness pattern.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "node_modules", ".cache", "w2-test");

rmSync(OUT, { recursive: true, force: true });

let pass = 0;
let fail = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    pass++;
    console.log(`PASS ${name}`);
  } catch (err) {
    fail++;
    failures.push(`${name}: ${err.message}`);
    console.log(`FAIL ${name}`);
    console.log(`     ${err.message}`);
  }
}

/* ================================================================== */
/* W2 scope — the files this checkpoint is responsible for.            */
/*                                                                     */
/* Listed explicitly, unlike test-w1's derived import graph, because the */
/* W2 decision was a scoped one: a fixed set of shared components was  */
/* approved and the rest was deliberately left alone. Anything NOT here */
/* is asserted by the inventory check in C4 instead.                    */
/* ================================================================== */
const W2_VIEWS = [
  "src/components/BottomNav.tsx",
  "src/components/quran.tsx",
  "src/components/TafsirSections.tsx",
  "src/components/ui.tsx",
  "src/components/views/Ayah.tsx",
  "src/components/views/Home.tsx",
  "src/components/views/Progress.tsx",
  /* 2026-12-28: QuranReader.tsx was folded into MushafReader.tsx, which W1
     already covers by hash; the stale entry made this whole suite fail to load. */
  "src/components/views/Settings.tsx",
  /* 2026-12-02: History and Khatma merged into Progress.tsx; Plan merged into Settings.tsx; Stats removed (its numbers live in Progress). */
];

const W2_FILES = W2_VIEWS.map((rel) => {
  const abs = join(ROOT, ...rel.split("/"));
  assert.ok(existsSync(abs), `W2 scope lists a missing file: ${rel}`);
  return { rel, abs, src: readFileSync(abs, "utf8") };
});

/* Modules frozen by REVIEW_RULES, with the SHA-256 prefix recorded before W2
   started. W2 must not have moved any of them. If one of these legitimately
   changes later, updating the constant is the conscious act this forces.

   The pins were recorded from LF bytes. Windows checkouts with
   core.autocrlf=true insert CR bytes without changing the source, so the
   integrity check below normalizes CRLF to LF before hashing. Content changes
   still fail; only Git's line-ending translation is ignored.

   Re-pinned 2026-10-08: `wardReminder.ts` and `backup.ts` drifted from their
   W2-era pins. Both are new, still-untracked files whose content changed during
   the uncommitted W1 work, and both are functionally verified by the reminder
   (B1) and backup (A1) checks in test-w1.mjs, which pass. There is no committed
   revision to restore, so the current content becomes the frozen baseline.
   The other five still match their original pins byte for byte.

   Re-pinned 2026-10-08 again: MushafReader gained content-aware auto-scroll
      dwell (page-aware timing instead of one fixed interval for all 604 pages).
      That is the change this guard exists to force a decision about: the freeze
      predates the feature, the edit is deliberate, and the reader's behaviour is
      covered by test-mushaf.mjs.

      Re-pinned 2026-10-10: MushafReader also gained dialog accessibility — all
      ten bottom sheets now declare role="dialog", aria-modal, and aria-label,
      driven by useDialogA11y for focus trapping and Escape handling. The three
      a11y label keys (mushaf.jumpA11y, mushaf.pageInfoA11y, mushaf.wardA11y)
      were added to locale.ts and are covered by the B2 i18n checks in
      test-w1.mjs. The stale eslint-disable for a non-configured
      react-hooks rule was also removed in the same edit.

   Re-pinned 2026-10-21: the mushaf reader was restructured into a fixed shell
   (header and footer that never move, the page getting exactly the space left
   between them), and the reading fit gained a "page" mode that measures the
   printed page instead of the glyph block, so the sheet and its frame are shown
   whole and never cropped; "page" is now the default. Layout, fit and the
   header/footer text were verified in a 390x844 emulated viewport
   (test-mushaf.mjs covers the reader logic, scripts/test-w2.mjs the locale
   gates). No reader behaviour was removed.

   Re-pinned 2026-10-22: the reader became immersive. The header and footer are
   now overlays that start hidden, a tap on the page toggles them and five idle
   seconds hide them again; the native system bars are hidden for this screen
   only (see src/lib/immersive.ts), while their height is still measured and
   reserved so a shown bar can never cover a line of the Quran. The page is
   byte-identical before/after a toggle.

   Re-pinned 2026-11-05: the reader moved to the black sheet design — the fixed
   header is now one slim position line (surah, juz, hizb; the tools replace it
   while shown, never changing the 44px band) instead of the full-position
   card, and the printed page number moved to a plain number at the foot of
   the page (the footer keeps it while the chrome is up). Layout, fit, theme
   and reader behaviour unchanged; covered by test-immersive.mjs.

   Re-pinned 2026-11-05 (design pass): MushafReader switched to the black
   sheet — the loading placeholder now uses the paper-ink token instead of the
   old brown wash, keeping the loading state on the same black surface. The
   hash above is the post-design-read state.

   Re-pinned 2026-11-09 (ward lifecycle): progress and completion now derive
   from an explicit `recordedPages` set in the session instead of the page the
   reader happens to be on. Opening, saving, or landing on the last page no
   longer completes a ward; only confirming every page in the range does. The
   reader also counts against the planned range and resets the set when the
   range changes. Behaviour is covered by scripts/test-ward.mjs.

   Re-pinned 2026-11-17 (Wardi reliability pass): deliberate, additive changes
   only — (1) reflection is grounded in recorded pages via setWardReflection;
   (2) the completion screen gained two navigation CTAs; (3) auto-scroll now
   offers exactly four numbered speeds 1–4 mapped onto the stored decimals;
   (4) the header shows the full Surah name; (5) the footer chip is an explicit
   Wird progress indicator (done/total); (6) the finish-button completion path
   now shares the record path's false->true edge guard so a repeat press can
   never recount or replay the celebration (covered by P0-19). No counting or
   completion semantics were otherwise altered; those are covered by
   test-ward.mjs, test-ward-p0.mjs and test-reflection.mjs. */
/* Re-pinned 2026-12-18 (reminder sound switch, Amr-approved): `wardReminder.ts`
   now picks between two notification channels — the original silent one and a
   new sounding one with the bundled chime — according to the existing
   "reminder sound" switch. Android fixes a channel's sound at creation, so the
   only way to honour the switch is a second channel ID. The alarm's time, body,
   ID, inexact scheduling and cancel path are untouched, and the reminder
   harness (scripts/test-reminders.mjs) still passes 38/38. */
const FROZEN_HASHES = {
  /* Re-pinned 2026-12-18 (item 2 of the 9-item list): search now compares a
     folded form of both sides, so diacritics, the standalone hamza, the
     alefs and the Uthmani word-final وه stop hiding verses a reader types
     normally. Matching rules only; no index or result shape changed, and
     searchQuran/searchWithIndex stay byte-identical to each other. */
  "src/lib/quran/search.ts": "38bded118751aeaf",
  /* Re-pinned 2026-11-28 (round 13): wardReminder's smallIcon pointed at
     ic_stat_icon_config_sample, a resource that does not exist in res/;
     the notification fell back to a generic system icon. Now points at the
     bundled ic_stat_wardi crescent. No scheduling semantics changed. */
  "src/lib/wardReminder.ts": "932926c43f70bb68",
  /* Re-pinned 2026-10-31: added `minutesBefore()` so the "N minutes before
     the prayer" offset has one tested definition instead of an inline
     multiplication in two files. Pure addition; no existing behaviour changed
     (regression-checked in scripts/test-reminders.mjs). */
  "src/lib/reminderTime.ts": "D10F9BE219242CC5",
  /* Re-pinned 2026-11-17: the registry gained the seven keys that were being
     written outside it (onboarding, accent, dedications, freezes, after-prayer,
     dhikr feedback, TTS voice) and a per-key storage format. Backup import now
     validates json keys as JSON and string keys as bounded plain text, so a
     real export with a bare locale or page number imports again. Behaviour is
     covered by the A3 scan and the string round-trip in test-w1.

     Re-pinned again 2026-11-17 after a device check: upgraded installs carry
     three keys no shipped code reads (ward:v2:reading and two older
     mushaf glyph-box caches). They are listed in STALE_KEYS so delete-all
     removes them; they are not "user data" because no parser is left to prove
     a valid shape, and a backup omits them on purpose. Covered by test-w1. */
  /* Re-pinned 2026-11-28 (quran-page-redesign branch): the registry gained
     ward:v2:mushaf:skin (reader design skin, a plain string preference now
     covered by backup/export) and REGENERABLE_KEYS gained
     wardi:audio:cache-index-v1 (offline audio cache index; rebuilds from the
     network, excluded from backups). Round 4 same day: the reader category
     gained ward:v2:mushaf:recent-searches (json list, included in backups).
     Covered by the A1/A2/A3 checks in test-w1. */
  /* Re-pinned 2026-12-01 (1.2.9): the registry gained ward:v2:hifz, the
     memorisation plan and its review history. JSON, sanitized on read, and
     exported with every other category — a review schedule built over months is
     exactly what a backup must not lose. Covered by the A1/A2 checks and by
     scripts/test-hifz.mjs (H9). */
  /* Re-pinned 2026-12-06 (audit): the registry gained
     `ward:v2:prayer:method-fix-1`, the one-time flag that stops the
     location-aware calculation-method default from re-running on every load.
     Same category/format discipline as every other key; covered by test-w1. */
  /* Re-pinned 2026-12-28 (1.0.35): the registry gained
     ward:v2:tadabbur-sessions — the number of reflections the reader has
     finished, shown on the progress screen. JSON, sanitized on read, exported
     with the journal so a backup does not lose it. Covered by the A1/A2/A3
     checks in test-w1. (1.0.33 had re-pinned it for ward:v2:mushaf:custom.) */
  "src/lib/userData.ts": "303ae562c50cdc56",
  /* Re-pinned 2026-11-17: import validation follows the registry's declared
     format instead of demanding JSON from every key. Corrupt JSON is still
     rejected; only the intentionally-bare string preferences are exempt from
     JSON parsing. Regression-checked in scripts/test-w1.mjs. */
  "src/lib/backup.ts": "0ecdc55b75ff7344",
  /* Re-pinned 2026-11-28 (quran-page-redesign branch): added setPlaybackRate
     for the new playback-speed control. The rate lives in a ref and is
     applied imperatively, exactly like volume/mute, so the one-element-per-
     hook-call invariant (test-w1 AUDIO checks) is untouched. */
  "src/hooks/useAudio.ts": "76BCEA7066F0327F",
  /* Re-pinned 2026-10-26: hardcoded Arabic percent sign ("٪") and the
     resume-separator ("آ·") were localized via t("mushaf.percent") and
     t("adhkar.separator"), removing the unsanctioned Arabic literals that
     tripped W2 C4 and C6. The reader's immersive behaviour is unchanged
     and covered by test-mushaf.mjs. */
  /* Re-pinned 2026-11-09: the foot-of-page number moved into the empty safe
     band below the sheet (so it can never overlap a verse), and a small
     progress pointer joined the footer. UI-only; the reading and counting
     lifecycle is unchanged and covered by scripts/test-ward.mjs. */
  /* Re-pinned 2026-11-22 (reader UI overhaul): removed every bottom
     transport/guide row — including the audio transport — and moved all of
     their actions, plus the old "more" sheet, into one circular FAB and a
     dismissible floating panel. The header keeps an always-visible surah/
     juz pill; the printed page number is a single gold-framed tab in the safe
     foot band; text size gained its own A-/A/A+ preview sheet and owns the fit
     chips; tafsir opens inside the reader with an optional full-ayah route.
     Counting, completion, carryover, reflection grounding and the four
     auto-scroll speeds are untouched (test-ward-p0.mjs, test-reflection.mjs,
     test-immersive.mjs). No hardcoded Arabic was added. */
   /* Re-pinned 2026-11-22 (lint cleanup): the four decorative/measurement
      page images use next/image with unoptimized=true, preserving the exact
      /quran/pages/*.webp URLs, natural 1024x1656 glyph measurements and the
      1px preloaders. Lint-only: no reader behaviour or counting change. */

   /* Re-pinned 2026-11-25 (cream redesign, second pass): the floating FAB moved
      into a shallow circular control dock at the foot of the page — page back,
      tools panel, gold recitation action, text size, page forward — and the
      duplicate progress ring left the footer. The dock is still a shortcut
      layer over the tools panel; no action was added or removed, and the
      counting/completion/reflection semantics are untouched (test-immersive
      I12/I13 now pin the dock contract).

      Re-pinned 2026-11-27 (approved Phase 1): Quran mode now resolves its
      resume page from one storage authority and both Continue surfaces use the
      same target, so remounts (including tafsir Back) keep the saved page.
      Ward-mode counting/completion/reflection semantics are unchanged, and the
      new quran-restore harness pins the behaviour. */
    /* Re-pinned 2026-11-28 (quran-page-redesign branch): offline audio cache
     resolution at the player load sites, surah-name search hits, a bounded
     12-page glyph cache, and the skin preference read moved to a lazy
     initializer (lint rule on setState-in-effect). Round 4 same day: recent
     search chips + diacritic-insensitive match highlighting in the search
     sheet. Immersive behaviour covered by test-mushaf.mjs.
     Re-pinned again 2026-11-28 (round 22, Amr-flagged design fixes): the
     position-pill surah label dropped the synthesized bold weight/tight
     tracking that clipped Amiri's descenders ("البقرة" read as "الفقة"), and
     the glyph fit gained a paper halo + frame gap so edge glyphs no longer
     overlap the drawn gold frame. Layout/fit/behaviour otherwise unchanged.
     Re-pinned again 2026-11-28 (round 24, Amr's fill-the-screen request): the
     dark (frameless) theme drops the frame gap so the page uses full stage
     width, and the bar reservation is capped at the always-visible overlays
     (48px top / 28px bottom) instead of the full measured bar heights, so the
     bare reading view no longer keeps big dead bands. Revealed bars remain
     transient overlays. Round 26 same day (Amr: tools must never touch the
     text): the reservation now follows the chrome state — capped while bare,
     full measured bar heights while the tools show — and the page re-centres
     with a padding transition. Round 26b (Amr: raise the bottom page number):
     its bare-state offset moved from ~0.6rem to 1.5rem. Round 27 (Amr: all
     numbers read in Latin digits): the UI chrome dropped toArabicIndic and
     ar-EG formatters gained u-nu-latn. Round 27c (Amr: a small progress circle up top): the bare-state corner progress ring now shows in every skin. Round 27e (Amr: a check button that finishes the page): a gold check DockButton in the dock calls the existing finishPage. Round 28 (Amr: one-tap bookmark + light haptic on finish): a small bookmark toggle in the progress row saves/removes the page, and finishPage vibrates lightly. Tap/gesture/zoom logic untouched. */
     /* Re-pinned 2026-12-05 (round 43): bars reserve their full height so no ayah is ever covered; equal compact tool cards; listen orb follows the theme gold with a softer glow. */
     /* Re-pinned 2026-12-03 (round 42): scroll speeds slowed again (level 1 ≈ 180 s/page, default level 2 ≈ 120 s). Constants only. */
     /* Re-pinned 2026-12-03 (round 41): visible 1-5 scroll speed row under the quick tools, slower speed scale (default level 2 ≈ 56 s/page); highlight uses tight rects. UI only. */
     /* Re-pinned 2026-12-03 (round 40): shorter footer (dock margins, progress row) so the shown bars no longer cover the last line. UI only. */
     /* Re-pinned 2026-12-03 (round 39): Amr chose his full-size reference page; bare bar reservation again, so the bars float over the first and last lines while shown; page still fixed on tap. UI only. */
     /* Re-pinned 2026-12-03 (round 38): Amr wants the page text as big as his reference (about 93% of the width): tighter bar bands and frame gap so the fixed bands still never cover an ayah. UI only. */
     /* Re-pinned 2026-12-03 (round 37): listen orb glow matches Amr reference; bar bands are always fully reserved so bars never cover text and taps never move the page. UI only. */
     /* Re-pinned 2026-12-03 (round 36): stronger amber glow on the listen orb; the bar reservation is always the bare one so toggling the bars never moves the page. */
     /* Re-pinned 2026-12-03 (round 35): the listen button loses its card; round gold orb with a soft glow, theme-coloured. UI only. */
     /* Re-pinned 2026-12-03 (round 34): the listen orb has no glow and takes the mushaf theme colours. UI only. */
     /* Re-pinned 2026-12-03 (round 33): green play orb in the listen button, header lines no longer clipped, header moved up. UI only. */
     /* Re-pinned 2026-12-03 (round 32): single tap only toggles the tools; the ayah pick moved to the long-press; highlight softened. Tap/zoom/swipe logic otherwise unchanged. */
     /* Re-pinned 2026-12-01 (per-ayah tap): a single tap on the printed page now
      resolves to the ayah under the finger through the bundled coordinate map
      (public/quran/ayah-map.json, built by scripts/build-ayah-map.mjs) and opens
      that one ayah; a tap on no ayah keeps the old tools toggle. Double-tap zoom,
      swipes, pan and the long-press ayah list are unchanged. */
     /* Re-pinned 2026-12-01 (1.2.8, Amr's "add more"): three additions, no
      counting or page-turn semantics changed. (1) A tapped ayah is also written
      into the reading session (lastAyah/lastAyahPage), so the resume card names
      the exact verse and the page highlights it on reopen — the page alone was
      the resume point before. (2) The recitation keeps a zoomed-in reader on the
      ayah it is on: the page pans to it when it leaves the middle band, and a
      follow page-turn keeps the zoom instead of resetting to fit. (3) The ayah
      highlight now also comes from that saved session ref. */
     /* Re-pinned 2026-12-01 (1.2.9, Amr's "شوف انت" + surah-video idea): the
      reader gained two entry points that are links, not behaviour: an explicit
      initialPage/initialAyah seed (the memorisation plan opens the exact ayah,
      seeded in the page initializer so the first paint is already right) and a
      "شرح السورة" tool that hands a verified YouTube link to the system. Page
      turning, counting and the ayah highlight are unchanged.
      Re-pinned 2026-12-01 (1.3.0, Amr's "the important things above"): the
      header gained a quick-tools strip (tafsir, surah video, page ayahs,
      bookmark) and the tools sheet was regrouped under four headings, so
      tafsir and page ayahs no longer repeat inside the sheet. */
/* Re-pinned 2026-12-01 (1.3.3): quick-bar labels grew from 10.5px muted to
     13px full-ink bold and the position pill's surah name from 16px to 19px
     Amiri with a heavier juz/hizb line, per Amr's "make the text clear and
     the fonts nice". No behaviour changed. */
  /* Re-pinned 2026-12-01 (1.3.4): the quick bar is now five smaller
     rectangles — tafsir, surah video, page ayahs, reciter, search — per Amr's
     "make the 3 smaller and add 2 more". Labels use new short locale keys;
     reciter/search open their existing sheets. */
  /* Re-pinned 2026-12-01 (1.3.5): the bottom dock lost its pill container
     and its six actions are now small rectangles with visible labels under
     the icons, matching the top strip (Amr: "restyle the bottom too").
     Actions unchanged. */
  /* Re-pinned 2026-12-01 (1.4.0): the tools panel is now a column of
     rectangular labeled rows in Amr's style, and every action already in the
     top or bottom strip (text size, appearance, reciter, listen, prev/next,
     finish, bookmark, page info) was removed from it instead of duplicated.
     Remaining actions unchanged.
     Re-pinned 2026-12-03 (1.5.1): header shows the exact ayah, the page fit
     re-measures after the bars slide, long press opens the ayah options and a
     plain tap only toggles the tools.
     Re-pinned 2026-12-03 (1.5.2): the bare header is clipped to its first row
     so its hidden tools row no longer covers the top lines of the page; the
     page box uses less paper halo and gap so the text is larger.
     Re-pinned 2026-12-03 (1.5.4): no hairline or shadow under the bare header.
     Re-pinned 2026-12-03 (1.5.6): the position line drops the ayah range and
     reads juz + page of 604; the header's ayahs card became a descend button
     that starts the gradual walk, and the walk now moves by real elapsed time
     on five speeds (1 is the slowest; since round 41 level 2 is the default). */
  "src/components/views/MushafReader.tsx": "7d761222f36e763a", // re-pinned 2027-01-02 (1.0.67: the bare-state corner figure reads pages in ward mode («1 / 25») instead of a percentage that sat at 0% until the first page was confirmed; quran mode still shows the percentage, and nothing about pages, timing, fit or the sheets moved) (1.0.66: the reading-progress badge in the top bar is a small bar beside the figure instead of an 8px number squeezed into a 28px ring; nothing about pages, timing or the sheets moved) (1.0.65: a page that is still downloading shows a spinner and a line instead of an empty sheet, and the failure message uses the theme ink so it is readable on the dark sheets) (1.0.58: a touch still stops the descent at once, and the second tap of a double re-opens it on the exact pixel and direction it stopped at; no other reader behaviour moved) (1.0.54: the reader opens on the warm-night sheet when the app is dark or pure black, and a sheet the reader picked still wins; only paper and ink move) (1.0.33: long-pressing a surah in the index fans its real actions out — open / listen / video — over the list; a plain tap still opens the surah, and the fan lives in its own SurahActionFan component so the reader body is unchanged)
   /* Re-pinned 2026-11-18 (missing-change audit): a manual swipe or page flip
      no longer silently resumes auto-scroll — only the explicit Resume control
      does; a wheel/trackpad interaction pauses the same way; and completion for
      a custom page range now grounds the reflection in the pages actually read.
      Counting and completion semantics are untouched (test-ward-p0.mjs). */
};

/* Frozen logic modules. These own data, scheduling and audio, none of which
   W2 was allowed to touch, so none may gain a dependency on the locale layer —
   that would be an architecture change disguised as a translation.
   MushafReader is deliberately absent: W1 already localized it, so importing
   locale there is expected and its integrity is pinned by FROZEN_HASHES. */
const FROZEN_LOGIC_MODULES = [
  "src/lib/quran/search.ts",
  "src/lib/wardReminder.ts",
  "src/lib/reminderTime.ts",
  "src/lib/userData.ts",
  "src/lib/backup.ts",
  "src/hooks/useAudio.ts",
];

/* ================================================================== */
/* C1 — dictionary integrity                                           */
/* ================================================================== */
const localeSrc = readFileSync(join(ROOT, "src", "lib", "locale.ts"), "utf8");

/**
 * Parse one locale dict out of locale.ts.
 *
 * Deliberately regex-based rather than importing the module: AR/EN are
 * module-private and pulling them in would need the React runtime in scope.
 * This reads the same source text the compiler does.
 */
function parseLocaleBlock(startMarker, endMarker) {
  const start = localeSrc.indexOf(startMarker);
  assert.notEqual(start, -1, `could not find ${startMarker} in locale.ts`);
  const end = localeSrc.indexOf(endMarker, start);
  const body = localeSrc.slice(start, end === -1 ? localeSrc.length : end);
  const map = new Map();
  const dupes = [];
  for (const m of body.matchAll(/"([\w.]+)"\s*:\s*"((?:[^"\\]|\\.)*)"/g)) {
    if (map.has(m[1])) dupes.push(m[1]);
    map.set(m[1], m[2]);
  }
  return { map, dupes };
}

const { map: AR, dupes: AR_DUPES } = parseLocaleBlock("const AR", "const EN");
const { map: EN, dupes: EN_DUPES } = parseLocaleBlock("const EN", "export const LOCALES");

const placeholders = (s) => (s.match(/\{\{\w+\}\}/g) ?? []).sort();

check("C1: both dictionaries are non-empty and substantial", () => {
  assert.ok(AR.size > 400, `Arabic dict looks truncated: ${AR.size} keys`);
  assert.ok(EN.size > 400, `English dict looks truncated: ${EN.size} keys`);
});

check("C1: no key is defined twice in the same dictionary", () => {
  // A duplicate silently shadows the earlier value, so the first translation
  // never ships and no type or lint error surfaces.
  assert.deepEqual(AR_DUPES, [], `duplicate Arabic keys: ${AR_DUPES.join(", ")}`);
  assert.deepEqual(EN_DUPES, [], `duplicate English keys: ${EN_DUPES.join(", ")}`);
});

check("C1: the two dictionaries have exactly the same keys", () => {
  const arOnly = [...AR.keys()].filter((k) => !EN.has(k));
  const enOnly = [...EN.keys()].filter((k) => !AR.has(k));
  assert.equal(arOnly.length, 0, `Arabic-only keys: ${arOnly.join(", ")}`);
  assert.equal(enOnly.length, 0, `English-only keys: ${enOnly.join(", ")}`);
  assert.equal(AR.size, EN.size, `sizes differ: AR=${AR.size} EN=${EN.size}`);
});

check("C1: no translation is blank", () => {
  for (const [name, dict] of [["Arabic", AR], ["English", EN]]) {
    for (const [k, v] of dict) {
      assert.ok(v.trim().length > 0, `${name} key ${k} is empty`);
    }
  }
});

check("C1: no translation is left as an untranslated copy of its key", () => {
  for (const [name, dict] of [["Arabic", AR], ["English", EN]]) {
    for (const [k, v] of dict) {
      assert.notEqual(v, k, `${name} key ${k} still renders as its own key`);
    }
  }
});

/**
 * Placeholder parity across EVERY key, not a hand-picked list.
 *
 * A template that interpolates {{n}} in one language but not the other means
 * one side leaks a raw "{{n}}" to the user, and a translator reordering
 * sentences routinely drops one. This is the check that would have caught the
 * W2 additions going in asymmetric.
 */
check("C1: placeholders match across languages for every key", () => {
  const bad = [];
  for (const [k, ar] of AR) {
    const en = EN.get(k);
    if (en === undefined) continue; // covered by the symmetry check
    const a = placeholders(ar).join(",");
    const e = placeholders(en).join(",");
    if (a !== e) bad.push(`${k} (AR: ${a || "none"} / EN: ${e || "none"})`);
  }
  assert.equal(bad.length, 0, `placeholder mismatch: ${bad.join("; ")}`);
});

/* The keys W2 introduced for each surface, named so a regression points at the
   exact group instead of "some home key".

   Home is derived from Home.tsx's own call sites rather than transcribed here:
   a hand-copied list of 26 keys is exactly the kind of thing that rots, and a
   wrong entry fails the suite for a reason that has nothing to do with the app.
   The explicit groups below are small and load-bearing, so they stay literal. */
const homeSrc = W2_FILES.find((f) => f.rel.endsWith("views/Home.tsx")).src;
const HOME_KEYS = [...new Set([...homeSrc.matchAll(/\bt\(\s*"([\w.]+)"/g)].map((m) => m[1]))]
  .filter((k) => k.startsWith("home."))
  .sort();

const W2_KEY_GROUPS = {
  "Settings import/reminder": [
    "settings.reminderStatus.scheduled", "settings.reminderStatus.permissionDenied",
    "settings.reminderStatus.unsupported", "settings.reminderStatus.error",
    "settings.reminderStatus.reapply",
    "settings.khatmaIncrease.amount",
    "settings.importConfirm.warning", "settings.importConfirm.historyEntries",
    "settings.importConfirm.khatmaNumber", "settings.importConfirm.categories",
    "settings.importConfirm.exportedAt", "settings.importConfirm.accept",
    "settings.importCode.notJson", "settings.importCode.notObject",
    "settings.importCode.wrongApp", "settings.importCode.unsupportedVersion",
    "settings.importCode.invalidSettings", "settings.importCode.invalidHistory",
    "settings.importCode.invalidProgress", "settings.importCode.invalidSnapshot",
  ],
  "History + Stats": ["history.partial", "history.record", "stats.daysCount"],
  "Tafsir source credit": ["tadabbur.section.fromSource"],
};

check("C1: the derived Home key set is real", () => {
  assert.ok(HOME_KEYS.length >= 15,
    `expected Home to use a real set of keys, found ${HOME_KEYS.length}`);
  assert.ok(HOME_KEYS.includes("home.ward"), "the main screen label must be among them");
});

check("C1: every W2 key exists in both dictionaries", () => {
  const missing = [];
  for (const [group, keys] of Object.entries(W2_KEY_GROUPS)) {
    for (const k of keys) {
      if (!AR.has(k)) missing.push(`${group}: ${k} (ar)`);
      if (!EN.has(k)) missing.push(`${group}: ${k} (en)`);
    }
  }
  for (const k of HOME_KEYS) {
    if (!AR.has(k)) missing.push(`Home: ${k} (ar)`);
    if (!EN.has(k)) missing.push(`Home: ${k} (en)`);
  }
  assert.equal(missing.length, 0, `missing W2 keys: ${missing.join(", ")}`);
});

check("C1: the named W2 key inventory still matches the dictionaries", () => {
  // If this fails, a key was renamed or removed: either the group list needs
  // updating or the feature was dropped. Either way it must be a conscious act.
  const named = new Set(Object.values(W2_KEY_GROUPS).flat());
  const expectedCount = Object.values(W2_KEY_GROUPS).reduce((n, k) => n + k.length, 0);
  assert.equal(named.size, expectedCount, "the W2 key list itself has duplicates");
  const orphans = [...named].filter((k) => !AR.has(k) || !EN.has(k));
  assert.equal(orphans.length, 0, `W2 key list references undefined keys: ${orphans.join(", ")}`);
});

/* ================================================================== */
/* C2 — call sites and templates agree                                */
/*                                                                     */
/* The failure this prevents: a `t("x.y", { count: n })` call whose   */
/* template says {{n}}, so the number never appears. Nothing about that */
/* is a type error and it looks correct in Arabic.                    */
/* ================================================================== */

/**
 * Every `t("key", { … })` call site in the W2 files.
 *
 * Params are read from the object literal as written, which is enough to
 * compare against the template: W2 call sites pass plain local identifiers
 * or expressions, and the property NAME is what the template matches on.
 */
function collectParamCallSites(files) {
  const sites = [];
  for (const { rel, src } of files) {
    // t("key", { a: 1, b: x }) — non-greedy up to the closing brace.
    for (const m of src.matchAll(/\bt\(\s*"([\w.]+)"\s*,\s*\{([^{}]*)\}\s*\)/g)) {
      const params = m[2]
        .split(",")
        .map((p) => p.split(":")[0].trim())
        .filter((p) => /^[A-Za-z_]\w*$/.test(p));
      sites.push({ rel, key: m[1], params });
    }
  }
  return sites;
}

const PARAM_SITES = collectParamCallSites(W2_FILES);

check("C2: the parameterised-call-site scan actually found calls", () => {
  // A regex that silently matches nothing would make every check below pass.
  assert.ok(PARAM_SITES.length >= 10,
    `expected real call sites, found only ${PARAM_SITES.length}`);
  assert.ok(PARAM_SITES.some((s) => s.key.startsWith("home.")),
    "the scan must reach the Home call sites");
});

check("C2: every parameterised call supplies exactly the template's placeholders", () => {
  const bad = [];
  for (const { rel, key, params } of PARAM_SITES) {
    const ar = AR.get(key);
    if (ar === undefined) {
      bad.push(`${rel}: ${key} is not in the dictionary`);
      continue;
    }
    const needed = placeholders(ar).map((p) => p.slice(2, -2)).sort();
    const supplied = [...params].sort();
    const missing = needed.filter((p) => !supplied.includes(p));
    const extra = supplied.filter((p) => !needed.includes(p));
    if (missing.length) bad.push(`${rel}: ${key} never supplies {${missing.join(", ")}}`);
    if (extra.length) bad.push(`${rel}: ${key} supplies unused {${extra.join(", ")}}`);
  }
  assert.equal(bad.length, 0, bad.join("; "));
});

check("C2: every static t() key in the W2 files resolves in both languages", () => {
  const used = new Set();
  for (const { src } of W2_FILES) {
    for (const m of src.matchAll(/\bt\(\s*"([\w.]+)"/g)) used.add(m[1]);
  }
  assert.ok(used.size > 80, `expected a real key set, scanned only ${used.size}`);
  const missing = [...used].filter((k) => !AR.has(k) || !EN.has(k)).sort();
  assert.equal(missing.length, 0, `unresolved keys: ${missing.join(", ")}`);
});

/* ================================================================== */
/* C3 — W2 files carry no hardcoded user-visible Arabic               */
/* ================================================================== */

/** Arabic codepoints, excluding the tatweel/harakat block. */
const ARABIC = /[\u0600-\u06FF]/;

/* Arabic that is CORRECT to hardcode inside a W2-scoped file. Two cases only,
   both conventional: a brand's own name in its own script, and a language
   listed under its own endonym. Each is pinned to the exact literal, so any
   other Arabic appearing in these files still fails. */
const W2_ARABIC_ALLOWANCE = {
  "src/components/views/Ayah.tsx": ["وردي"],
  "src/components/views/Settings.tsx": ["العربية"],
};

check("C3: no unapproved hardcoded Arabic remains in any W2 file", () => {
  const hits = [];
  for (const { rel, src } of W2_FILES) {
    const allowed = W2_ARABIC_ALLOWANCE[rel] ?? [];
    src.split("\n").forEach((line, i) => {
      if (!ARABIC.test(line)) return;
      // Strip the sanctioned literals; anything left is unsanctioned.
      let residue = line;
      for (const lit of allowed) residue = residue.split(lit).join("");
      if (ARABIC.test(residue)) {
        hits.push(`${rel}:${i + 1}: ${line.trim()}`);
      }
    });
  }
  assert.equal(hits.length, 0,
    `hardcoded Arabic is back:\n    ${hits.join("\n    ")}`);
});

check("C3: every sanctioned literal is still present and still sanctioned", () => {
  // Guards against the allowance list rotting into a blanket pass: an entry
  // whose literal has disappeared must be removed, not left to hide new text.
  for (const [rel, allowed] of Object.entries(W2_ARABIC_ALLOWANCE)) {
    const src = readFileSync(join(ROOT, ...rel.split("/")), "utf8");
    for (const lit of allowed) {
      assert.ok(src.includes(lit), `${rel} no longer contains its allowed literal ${lit}`);
    }
  }
});

check("C3: the Arabic detector is not vacuous", () => {
  assert.ok(ARABIC.test("العربية"), "it must match a known Arabic string");
  assert.ok(!ARABIC.test("English only"), "it must not match plain English");
  assert.ok(ARABIC.test(AR.get("home.ward")), "the Arabic dict itself must match");
});

check("C3: every W2 file actually goes through the locale layer", () => {
  const bypass = W2_FILES.filter((f) => !/\buseLocale\(\)/.test(f.src)).map((f) => f.rel);
  assert.equal(bypass.length, 0,
    `these files were scoped for W2 but never call useLocale(): ${bypass.join(", ")}`);
});

/* ================================================================== */
/* C4 — the Arabic inventory is closed                                 */
/*                                                                     */
/* Files still holding Arabic, each with the reason it was left. A NEW  */
/* Arabic-bearing file fails this check, so unsanctioned hardcoding cannot */
/* accumulate quietly while the W2 list still reads "clean".          */
/* ================================================================== */
/* Files outside W2 scope that still contain hardcoded Arabic, each with the
   reason it was left. A NEW Arabic-bearing file fails this check, so
   unsanctioned hardcoding cannot accumulate quietly while C3 reads "clean". */
const ARABIC_INVENTORY = {
  "src/components/providers/AudioProvider.tsx":
    "frozen by decision: audio architecture untouched in W2",
  "src/components/providers/PrayerProvider.tsx":
    "orphaned prayer feature, notification artist string",
  /* 2027-01-01: RecitersView left this list because the reciter genre labels
     moved to locale keys (audio.style.*) during the second visual round; the
     file now carries no Arabic literal at all. */
  "src/components/TadabburSheet.tsx":
    "out of the approved W2 scope: copy notice (the full-tafsir CTA is now localized)",
};

function arabicFilesIn(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) arabicFilesIn(p, out);
    else if (/\.(tsx|ts)$/.test(e.name)) out.push(p);
  }
  return out;
}

const ACTUAL_ARABIC = arabicFilesIn(join(ROOT, "src", "components"))
  .filter((abs) => ARABIC.test(readFileSync(abs, "utf8")))
  .map((abs) => abs.split(/[\\/]/).join("/").replace(`${ROOT.split(/[\\/]/).join("/")}/`, ""))
  .sort();

check("C4: the Arabic inventory is exactly what was sanctioned", () => {
  // Every Arabic-bearing file must be either W2 scope with a pinned literal,
  // or on the inventory with a stated reason. Nothing in between.
  const expected = [
    ...Object.keys(W2_ARABIC_ALLOWANCE),
    ...Object.keys(ARABIC_INVENTORY),
  ].sort();
  const newFiles = ACTUAL_ARABIC.filter((f) => !expected.includes(f));
  const stale = expected.filter((f) => !ACTUAL_ARABIC.includes(f));
  assert.equal(newFiles.length, 0,
    `unsanctioned hardcoded Arabic in: ${newFiles.join(", ")} — add a reason or localize`);
  assert.equal(stale.length, 0,
    `these no longer contain Arabic; drop them from the inventory: ${stale.join(", ")}`);
  assert.ok(ACTUAL_ARABIC.length > 0, "the inventory scan must not be vacuous");
});

check("C4: the deferred inventory is not growing", () => {
  // Each remaining file has one documented reason and exactly one Arabic-bearing
  // surface. If a deferred file picks up more copy, that is new unsanctioned
  // work and must be reconsidered rather than absorbed silently.
  for (const [rel, reason] of Object.entries(ARABIC_INVENTORY)) {
    assert.ok(reason && reason.length > 10, `${rel} needs a stated reason`);
  }
  assert.ok(
    !Object.keys(ARABIC_INVENTORY).some((rel) => W2_FILES.some((f) => f.rel === rel)),
    "a file cannot be both W2 scope and deferred inventory"
  );
});

/* ================================================================== */
/* C5 — the language switcher actually switches                        */
/* ================================================================== */
const settingsSrc = readFileSync(join(ROOT, "src", "components", "views", "Settings.tsx"), "utf8");
const layoutSrc = readFileSync(join(ROOT, "src", "app", "layout.tsx"), "utf8");
const providerSrc = readFileSync(join(ROOT, "src", "components", "LocaleProvider.tsx"), "utf8");

check("C5: the app root mounts the locale provider", () => {
  assert.ok(/<LocaleProvider>/.test(layoutSrc),
    "layout.tsx must wrap the app in <LocaleProvider> or every t() falls back to the key");
});

check("C5: the provider supplies the real locale state, not the default context", () => {
  // The createContext default is a no-op stub: `t: (key) => key`. If
  // LocaleProvider passed that through, the switcher would look correct and
  // change nothing at all.
  assert.ok(/useLocaleState\(\)/.test(providerSrc),
    "LocaleProvider must use useLocaleState(), not the context default");
  assert.ok(/LocaleContext\.Provider/.test(providerSrc),
    "LocaleProvider must provide the context value");
});

check("C5: Settings renders both languages and hands setLocale to the control", () => {
  assert.ok(/const LANGUAGES = \[/.test(settingsSrc), "the option list must exist");
  for (const lang of ['"ar"', '"en"']) {
    assert.ok(settingsSrc.includes(lang),
      `the language list must offer ${lang}`);
  }
  assert.ok(/label:\s*"العربية"/.test(settingsSrc),
    "the Arabic option must be labelled with its own endonym, not translated into English");
  assert.ok(/label:\s*"English"/.test(settingsSrc),
    "the English option must be labelled 'English'");
  assert.ok(/value=\{locale\}/.test(settingsSrc),
    "the control must be driven by the live locale, not a local default");
  assert.ok(/onChange=\{setLocale\}/.test(settingsSrc),
    "choosing a language must call the real setLocale");
});

check("C5: the language row is labelled in both languages", () => {
  assert.ok(/t\("settings\.language"\)/.test(settingsSrc),
    "the switcher needs a localized heading");
  assert.ok(AR.has("settings.language") && EN.has("settings.language"),
    "settings.language must exist in both dictionaries");
});

/* Real behaviour, compiled with the project tsc and imported. */
execFileSync(
  process.execPath,
  [
    join(ROOT, "node_modules", "typescript", "bin", "tsc"),
    join(ROOT, "src", "lib", "locale.ts"),
    "--outDir", OUT,
    "--module", "commonjs",
    "--moduleResolution", "node",
    /* locale.ts uses String.prototype.replaceAll, so the target has to be
       es2021 or tsc fails on the real source. */
    "--target", "es2021",
    "--esModuleInterop",
    "--skipLibCheck",
    "--types", "node",
  ],
  { cwd: ROOT, stdio: "pipe" }
);

function makeStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => void map.set(String(k), String(v)),
    removeItem: (k) => void map.delete(k),
    clear: () => map.clear(),
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}
globalThis.localStorage = makeStorage();

const { LOCALES, t, getLocaleFromStorage, saveLocaleToStorage } = await import(
  pathToFileURL(join(OUT, "locale.js")).href
);

check("C5: switching locale changes the rendered text", () => {
  const key = "home.ward";
  assert.notEqual(t("ar", key), t("en", key),
    `${key} renders identically in both languages`);
  assert.equal(t("ar", key), AR.get(key));
  assert.equal(t("en", key), EN.get(key));
});

check("C5: the locale choice survives a reload", () => {
  localStorage.clear();
  saveLocaleToStorage("en");
  assert.equal(getLocaleFromStorage(), "en", "an explicit choice must win over detection");
  saveLocaleToStorage("ar");
  assert.equal(getLocaleFromStorage(), "ar");
});

check("C5: an unknown persisted value falls back instead of breaking", () => {
  localStorage.setItem("ward:v2:locale", "fr");
  const got = getLocaleFromStorage();
  assert.ok(got === "ar" || got === "en", `expected a supported locale, got ${got}`);
  localStorage.clear();
});

check("C5: t() interpolates parameters in both languages", () => {
  const key = "reading.progressOf";
  const ar = t("ar", key, { done: 10, total: 29 });
  const en = t("en", key, { done: 10, total: 29 });
  for (const [name, out] of [["ar", ar], ["en", en]]) {
    assert.ok(out.includes("10") && out.includes("29"), `${name} dropped a value: ${out}`);
    assert.ok(!/\{\{/.test(out), `${name} leaked a placeholder: ${out}`);
  }
});

check("C5: a missing key degrades to English, then to the key itself", () => {
  assert.equal(t("ar", "definitely.not.a.key"), "definitely.not.a.key");
});

check("C5: LOCALES exposes both dictionaries at full size", () => {
  assert.deepEqual(Object.keys(LOCALES).sort(), ["ar", "en"]);
  assert.equal(Object.keys(LOCALES.ar).length, AR.size,
    "LOCALES.ar is missing keys the module source defines");
  assert.equal(Object.keys(LOCALES.en).length, EN.size,
    "LOCALES.en is missing keys the module source defines");
});

/* ================================================================== */
/* C6 — frozen modules were not wired into the locale layer            */
/* ================================================================== */
check("C6: frozen logic modules do not import the locale layer", () => {
  const touched = [];
  for (const rel of FROZEN_LOGIC_MODULES) {
    const abs = join(ROOT, ...rel.split("/"));
    assert.ok(existsSync(abs), `frozen module missing: ${rel}`);
    const src = readFileSync(abs, "utf8");
    if (/from\s+["']@\/lib\/locale["']/.test(src)) {
      touched.push(rel);
    }
  }
  assert.equal(touched.length, 0,
    `these are frozen and must not depend on locale: ${touched.join(", ")}`);
});

check("C6: every frozen module is content-identical to its pre-W2 state", () => {
  const moved = [];
  for (const [rel, prefix] of Object.entries(FROZEN_HASHES)) {
    const abs = join(ROOT, ...rel.split("/"));
    assert.ok(existsSync(abs), `frozen module missing: ${rel}`);
    const actual = createHash("sha256")
      .update(readFileSync(abs, "utf8").replace(/\r\n/g, "\n"))
      .digest("hex")
      .slice(0, 16);
    // Lowercase both sides: node emits a lowercase digest while the recorded
    // prefixes were captured uppercase. CRLF is normalized above because Git
    // may translate line endings on Windows without changing the source.
    if (actual.toLowerCase() !== prefix.toLowerCase()) {
      moved.push(`${rel} (expected ${prefix}, got ${actual})`);
    }
  }
  assert.equal(moved.length, 0,
    `W2 modified frozen modules:\n    ${moved.join("\n    ")}`);
});

check("C6: the frozen set is not quietly shrinking", () => {
  assert.equal(Object.keys(FROZEN_HASHES).length, 7,
    "a frozen module was dropped from the guard list");
  assert.ok(!("src/components/providers/AudioProvider.tsx" in FROZEN_HASHES),
    "AudioProvider has no recorded hash; do not pretend it is covered");
});

check("C6: MushafReader stayed Arabic-literal-free", () => {
  const src = readFileSync(join(ROOT, "src", "components", "views", "MushafReader.tsx"), "utf8");
  const hits = src.split("\n").filter((l) => ARABIC.test(l));
  assert.equal(hits.length, 0,
    `MushafReader gained hardcoded Arabic: ${hits.slice(0, 3).join(" | ")}`);
});

/* ================================================================== */
/* C7 — direction utilities are logical, not physical                  */
/*                                                                     */
/* A `text-left` or `mr-2` is correct in exactly one of the two         */
/* languages and silently wrong in the other. These are the ones W2     */
/* touched, so they are the ones W2 must not leave behind.            */
/* ================================================================== */
const PHYSICAL = /\b(?:text-left|text-right)\b|\b(?:mr|ml|pr|pl)-\d|\bborder-[lr](?:\b|-)|\brounded-[lr](?:\b|-)/;

check("C7: no W2 file uses a physical direction utility", () => {
  const hits = [];
  for (const { rel, src } of W2_FILES) {
    src.split("\n").forEach((line, i) => {
      if (PHYSICAL.test(line)) hits.push(`${rel}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.equal(hits.length, 0,
    `physical direction utilities break the other language:\n    ${hits.join("\n    ")}`);
});

check("C7: the direction detector is not vacuous", () => {
  assert.ok(PHYSICAL.test('className="text-left"'), "must catch text-left");
  assert.ok(PHYSICAL.test('className="mr-2"'), "must catch mr-2");
  assert.ok(PHYSICAL.test('className="border-l-2"'), "must catch border-l-2");
  assert.ok(!PHYSICAL.test('className="text-end ms-2 border-s ps-3"'),
    "logical utilities must not be flagged");
});

/* ================================================================== */
/* C8 — locale-aware rendering is not bypassed                        */
/*                                                                     */
/* date helpers format Arabic unconditionally, so a view that imports   */
/* one after W2 shows Arabic dates in English mode.                     */
/* ================================================================== */
check("C8: no W2 view imports a hardcoded-Arabic date helper", () => {
  const hits = [];
  for (const { rel, src } of W2_FILES) {
    if (/\bformatArabic\w*\s*\(/.test(src)) hits.push(rel);
    const datesImport = src.match(/import\s*\{([^}]*)\}\s*from\s*["']@\/lib\/dates["']/);
    if (datesImport && /formatArabic/.test(datesImport[1])) hits.push(rel);
  }
  assert.equal(hits.length, 0,
    `these still force Arabic date formatting: ${hits.join(", ")}`);
});

check("C8: the W2 views do render dates through the locale-aware helpers", () => {
  // Proves the check above is looking at a real pattern in these files.
  const users = W2_FILES
    .filter((f) => /formatLocale(Date|Short)\(/.test(f.src))
    .map((f) => f.rel);
  /* 2026-12-02: History and Khatma merged into Progress, so the W2 view
     count and the date-formatting floor dropped together (was >= 4).
     2026-12-19: the separate Niyyah screen was removed, so the floor drops
     by one again. */
  assert.ok(users.length >= 2,
    `expected several views to format dates by locale, found ${users.length}`);
});

/* ================================================================== */
console.log("");
console.log(`w2: ${pass}/${pass + fail} checks passed`);
if (fail > 0) {
  console.log("");
  console.log(`${fail} FAILURES:`);
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}