/**
 * Memorisation plan contract (lib/hifz.ts + its screen).
 *
 * The engine is pure, so it is compiled with the project tsc and exercised
 * against a fixture of the real chapter table facts. What these checks protect:
 *  - the defaults are the ones the report promises (3 new ayahs, 10 reviews,
 *    from the end of the mushaf);
 *  - the walk never invents an ayah, never runs past the ends of the Quran, and
 *    stops for good once it is finished;
 *  - a review only comes back after its interval, and grows each time;
 *  - a stored plan is sanitized (a broken value cannot schedule anything);
 *  - the key is registered for backup/reset, and the screen really is wired to
 *    the engine rather than re-implementing it.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "node_modules", ".cache", "hifz-test");
const LIB = join(ROOT, "src", "lib", "hifz.ts");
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
    _map: map,
  };
}

globalThis.localStorage = makeStorage();
const LS = globalThis.localStorage;

const {
  HIFZ_KEY,
  REVIEW_INTERVALS,
  defaultHifzPlan,
  defaultHifzProgress,
  dayKey,
  daysBetween,
  stepCursor,
  nextAyahs,
  groupAyahs,
  dueSegments,
  completeNew,
  markReviewed,
  todayView,
  memorizedCount,
  loadHifz,
  saveHifz,
  sanitizePlan,
  sanitizeProgress,
} = await import(pathToFileURL(join(OUT, "hifz.js")).href);

/* A real chapter table: surah number, name and ayah count (Juz 30 tail). */
const CHAPTERS = [
  { id: 105, name: "الفيل", ayahCount: 5 },
  { id: 106, name: "قريش", ayahCount: 4 },
  { id: 107, name: "الماعون", ayahCount: 7 },
  { id: 108, name: "الكوثر", ayahCount: 3 },
  { id: 109, name: "الكافرون", ayahCount: 6 },
  { id: 110, name: "النصر", ayahCount: 3 },
  { id: 111, name: "المسد", ayahCount: 5 },
  { id: 112, name: "الإخلاص", ayahCount: 4 },
  { id: 113, name: "الفلق", ayahCount: 5 },
  { id: 114, name: "الناس", ayahCount: 6 },
];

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

const fresh = () => ({ plan: defaultHifzPlan(), progress: defaultHifzProgress() });

/* 1 — the defaults the report promises. */
check("H1: the default plan is 3 new ayahs, 10 reviews, from the end", () => {
  const plan = defaultHifzPlan();
  assert.equal(plan.ayahsPerDay, 3);
  assert.equal(plan.reviewsPerDay, 10);
  assert.equal(plan.order, "from-end");
  assert.equal(plan.paused, false);
  const progress = defaultHifzProgress();
  assert.deepEqual(progress.cursor, { surah: 114, ayah: 1 });
});

/* 2 — the walk: surahs descend, ayahs ascend, and it stops at the ends. */
check("H2: the walk moves forward inside a surah and down through the surahs", () => {
  assert.deepEqual(stepCursor({ surah: 114, ayah: 5 }, "from-end", CHAPTERS), {
    surah: 114,
    ayah: 6,
  });
  assert.deepEqual(stepCursor({ surah: 114, ayah: 6 }, "from-end", CHAPTERS), {
    surah: 113,
    ayah: 1,
  });
  assert.equal(stepCursor({ surah: 105, ayah: 5 }, "from-end", CHAPTERS), null);
  assert.deepEqual(stepCursor({ surah: 1, ayah: 7 }, "from-start", CHAPTERS), null);
});

/* 3 — a day's portion is exactly ayahsPerDay and follows the plan. */
check("H3: today's portion is the next N ayahs, grouped by surah", () => {
  const state = fresh();
  const refs = nextAyahs(state.progress, state.plan, CHAPTERS);
  assert.deepEqual(refs, [
    { surah: 114, ayah: 1 },
    { surah: 114, ayah: 2 },
    { surah: 114, ayah: 3 },
  ]);
  assert.deepEqual(groupAyahs(refs), [{ surah: 114, from: 1, to: 3 }]);
});

/* 4 — finishing a day advances the cursor, records one unit, and is idempotent. */
check("H4: finishing a day records it once and moves the cursor", () => {
  let state = fresh();
  const today = "2026-12-01";
  state = completeNew(state, CHAPTERS, today);
  assert.equal(state.progress.segments.length, 1);
  assert.deepEqual(state.progress.cursor, { surah: 114, ayah: 4 });
  assert.equal(memorizedCount(state.progress), 3);
  assert.equal(state.progress.history[0].newAyahs, 3);
  const again = completeNew(state, CHAPTERS, today);
  assert.equal(again.progress.segments.length, 1, "a second press must not double the load");
  assert.deepEqual(again.progress.cursor, { surah: 114, ayah: 4 });
  assert.equal(todayView(state, CHAPTERS, today).newDone, true);
});

/* 5 — the review ladder: due after 1 day, then 3, then 7… and never sooner. */
check("H5: a unit returns after 1 day, then 3, and grows each review", () => {
  let state = fresh();
  state = completeNew(state, CHAPTERS, "2026-12-01");
  const id = state.progress.segments[0].id;
  assert.equal(dueSegments(state.progress, state.plan, "2026-12-01").length, 0);
  assert.equal(dueSegments(state.progress, state.plan, "2026-12-02").length, 1);
  state = { ...state, progress: markReviewed(state.progress, id, "2026-12-02") };
  assert.equal(state.progress.segments[0].strength, 1);
  assert.equal(dueSegments(state.progress, state.plan, "2026-12-03").length, 0);
  assert.equal(dueSegments(state.progress, state.plan, "2026-12-05").length, 1);
  assert.deepEqual(REVIEW_INTERVALS.slice(0, 4), [1, 3, 7, 14]);
});

/* 6 — reviews per day is a cap, and 0 means none. */
check("H6: the daily review cap is honoured", () => {
  let state = fresh();
  state = completeNew(state, CHAPTERS, "2026-12-01");
  state = completeNew({ ...state, progress: { ...state.progress, history: [] } }, CHAPTERS, "2026-12-01");
  const three = {
    ...state.progress,
    segments: [
      { id: "a", surah: 114, from: 1, to: 1, learnedOn: "2026-11-01", lastReview: null, strength: 0 },
      { id: "b", surah: 113, from: 1, to: 1, learnedOn: "2026-11-02", lastReview: null, strength: 0 },
      { id: "c", surah: 112, from: 1, to: 1, learnedOn: "2026-11-03", lastReview: null, strength: 0 },
    ],
  };
  const plan = { ...defaultHifzPlan(), reviewsPerDay: 2 };
  assert.equal(dueSegments(three, plan, "2026-12-01").length, 2);
  assert.equal(dueSegments(three, { ...plan, reviewsPerDay: 0 }, "2026-12-01").length, 0);
  /* most overdue first */
  assert.equal(dueSegments(three, plan, "2026-12-01")[0].id, "a");
});

/* 7 — a paused plan offers nothing, but keeps its history. */
check("H7: pausing stops new portions and reviews without losing them", () => {
  let state = fresh();
  state = completeNew(state, CHAPTERS, "2026-12-01");
  const paused = { plan: { ...state.plan, paused: true }, progress: state.progress };
  const view = todayView(paused, CHAPTERS, "2026-12-02");
  assert.equal(view.newRefs.length, 0);
  assert.equal(view.due.length, 0);
  assert.equal(memorizedCount(paused.progress), 3);
});

/* 8 — reaching the end of the Quran is final, not a wrap-around. */
check("H8: the plan finishes at the last ayah and stays finished", () => {
  const progress = {
    version: 1,
    cursor: { surah: 105, ayah: 4 },
    finished: false,
    segments: [],
    history: [],
  };
  const state = { plan: defaultHifzPlan(), progress };
  const done = completeNew(state, CHAPTERS, "2026-12-01");
  assert.equal(done.progress.finished, true);
  assert.equal(nextAyahs(done.progress, done.plan, CHAPTERS).length, 0);
  const tomorrow = todayView(done, CHAPTERS, "2026-12-02");
  assert.equal(tomorrow.newRefs.length, 0);
  assert.equal(tomorrow.finished, true);
});

/* 9 — storage: round trip, sanitizing, and the registered key. */
check("H9: a stored plan round-trips and a broken one is sanitized", () => {
  LS.clear();
  const state = completeNew(fresh(), CHAPTERS, "2026-12-01");
  saveHifz(state);
  const back = loadHifz(CHAPTERS);
  assert.equal(back.progress.segments.length, 1);
  assert.deepEqual(back.progress.cursor, { surah: 114, ayah: 4 });

  LS.setItem(
    HIFZ_KEY,
    JSON.stringify({
      plan: { ayahsPerDay: 999, reviewsPerDay: -5, order: "sideways", paused: "yes" },
      progress: {
        cursor: { surah: 300, ayah: 900 },
        segments: [{ surah: 114, from: 5, to: 2 }],
        history: "nope",
      },
    })
  );
  const fixed = loadHifz(CHAPTERS);
  assert.equal(fixed.plan.ayahsPerDay, 10, "clamped to the allowed maximum");
  assert.equal(fixed.plan.reviewsPerDay, 0);
  assert.equal(fixed.plan.order, "from-end");
  assert.equal(fixed.plan.paused, false);
  assert.equal(fixed.progress.cursor.surah, 114);
  assert.equal(fixed.progress.segments.length, 0, "an inverted range is dropped");
  assert.deepEqual(fixed.progress.history, []);

  LS.setItem(HIFZ_KEY, "{not json");
  assert.equal(loadHifz(CHAPTERS).progress.segments.length, 0);

  const registry = read("src/lib/userData.ts");
  assert.ok(registry.includes('"ward:v2:hifz"'), "the key must be registered for backup/reset");
});

/* 10 — the screen uses the engine instead of re-implementing it. */
check("H10: the memorisation screen is wired to the engine", () => {
  const view = read("src/components/views/Hifz.tsx");
  for (const call of ["loadHifz(", "todayView(", "completeNew(", "markReviewed(", "saveHifz("]) {
    assert.ok(view.includes(call), `the screen must call ${call}`);
  }
  assert.ok(view.includes('t("hifz.ayahsPerDay")'), "ayahs per day must be adjustable");
  assert.ok(view.includes('t("hifz.reviewsPerDay")'), "reviews per day must be adjustable");
  assert.ok(view.includes("SegmentControl<HifzOrder>"), "the direction must be adjustable");
  assert.ok(view.includes("onOpenAyah("), "the plan must be able to open the mushaf");

  const home = read("src/components/views/Home.tsx");
  assert.ok(home.includes('onOpen("hifz")'), "Home must link to the plan");
  const page = read("src/app/page.tsx");
  assert.ok(page.includes('<HifzView'), "the view must be routable");
  assert.ok(page.includes("initialPage={mushafTarget?.page ?? null}"), "the reader must open at the planned ayah");

  const locale = read("src/lib/locale.ts");
  const keys = locale.match(/"hifz\.title"/g) ?? [];
  assert.equal(keys.length, 2, "both languages must carry the plan strings");
});

/* 11 — the date maths is calendar-day based, not UTC-based. */
check("H11: day differences are calendar days", () => {
  assert.equal(daysBetween("2026-12-01", "2026-12-02"), 1);
  assert.equal(daysBetween("2026-11-30", "2026-12-01"), 1);
  assert.equal(daysBetween("2026-12-02", "2026-12-01"), -1);
  assert.match(dayKey(new Date(2026, 11, 1, 23, 30)), /^2026-12-01$/);
});

console.log(`\nHifz: ${pass} passed, ${failures.length} failed`);
if (failures.length) {
  console.error(`\nFailures:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
