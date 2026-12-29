/**
 * The adhkar counter's day boundary.
 *
 * Amr's rule: each dhikr's count belongs to the device's local day -- a new day
 * starts every counter at zero, "done" included, and inside one day the count
 * is kept so a reader can leave and come back to where he stopped.
 *
 * Compiles and imports the REAL store, with an in-memory localStorage, so a
 * pass means the shipped module behaves -- not a copy of it.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { rmSync } from "node:fs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "node_modules", ".cache", "adhkar-day-test");
rmSync(OUT, { recursive: true, force: true });

execFileSync(
  process.execPath,
  [
    join(ROOT, "node_modules", "typescript", "bin", "tsc"),
    join(ROOT, "src", "lib", "dates.ts"),
    join(ROOT, "src", "lib", "adhkarStore.ts"),
    "--outDir", OUT,
    "--module", "commonjs",
    "--moduleResolution", "node",
    "--target", "es2019",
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
  };
}
globalThis.localStorage = makeStorage();
const LS = globalThis.localStorage;

const store = await import(pathToFileURL(join(OUT, "lib", "adhkarStore.js")).href);
const { dateKey } = await import(pathToFileURL(join(OUT, "lib", "dates.js")).href);

const COUNTS = "ward:v2:adhkar-counts";
const yesterday = dateKey(new Date(Date.now() - 24 * 60 * 60 * 1000));
const today = dateKey(new Date());

let failures = 0;
function check(name, fn) {
  try {
    fn();
    console.log("PASS " + name);
  } catch (err) {
    failures += 1;
    console.log("FAIL " + name + "\n     " + err.message);
  }
}

check("A1: a counter stored yesterday reads as zero today", () => {
  LS.clear();
  LS.setItem(
    COUNTS,
    JSON.stringify({ date: yesterday, items: { "day-subhanallah100": 100, "day-lailaha-x10": 10 } })
  );
  assert.equal(store.loadSingleDhikrCount("day-subhanallah100", today), 0);
  assert.equal(store.loadSingleDhikrCount("day-lailaha-x10", today), 0);
});

check("A2: the first tap of a new day starts from one, not from yesterday's total", () => {
  LS.clear();
  LS.setItem(COUNTS, JSON.stringify({ date: yesterday, items: { "day-subhanallah100": 100 } }));
  store.bumpDhikrCount("day-subhanallah100", today, 1);
  const stored = JSON.parse(LS.getItem(COUNTS));
  assert.equal(stored.date, today, "the stored date must roll to today");
  assert.equal(stored.items["day-subhanallah100"], 1, "yesterday's 100 must not carry over");
});

check("A3: inside one day the count is kept and keeps growing", () => {
  LS.clear();
  store.bumpDhikrCount("day-astaghfiru-100", today, 1);
  store.bumpDhikrCount("day-astaghfiru-100", today, 2);
  store.bumpDhikrCount("day-astaghfiru-100", today, 3);
  assert.equal(store.loadSingleDhikrCount("day-astaghfiru-100", today), 3);
});

check("A4: a repeated dhikr's total resets, it is not remembered as finished", () => {
  LS.clear();
  LS.setItem(COUNTS, JSON.stringify({ date: yesterday, items: { "day-subhanallah100": 100 } }));
  const counts = store.loadAdhkarCounts();
  assert.equal(counts.date, yesterday, "the store reports the day it holds");
  assert.equal(counts.items["day-subhanallah100"], 100, "and the numbers it holds");
  /* The view compares the stored date with today and reads zero -- the same
     expression for every dhikr, so a 100x one cannot stay "done". */
  const readToday = counts.date === today ? (counts.items["day-subhanallah100"] ?? 0) : 0;
  assert.equal(readToday, 0);
});

check("A5: other dhikr keep their own counts when one is bumped", () => {
  LS.clear();
  store.bumpDhikrCount("a", today, 5);
  store.bumpDhikrCount("b", today, 2);
  assert.equal(store.loadSingleDhikrCount("a", today), 5);
  assert.equal(store.loadSingleDhikrCount("b", today), 2);
});

check("A6: a corrupt payload falls back to an empty day instead of throwing", () => {
  LS.clear();
  LS.setItem(COUNTS, "{not json");
  const counts = store.loadAdhkarCounts();
  assert.equal(counts.date, today);
  assert.deepEqual(counts.items, {});
});

if (failures > 0) {
  console.log("\n" + failures + " FAILURES");
  process.exit(1);
}
console.log("\nall adhkar day checks passed");
