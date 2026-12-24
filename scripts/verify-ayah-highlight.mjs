#!/usr/bin/env node
/**
 * Verifies the ayah highlights in public/quran/ayah-map.json against the page
 * rasters: every one of the 6,236 ayahs, every line it is printed on.
 *
 * What it checks, per ayah per line
 * ---------------------------------
 * 1. start / end  — the highlight's left and right edge against the ayah's own
 *    printed words on that line. The words are found from the ink alone: from
 *    the edge, ink that continues within a word gap (and is not an ayah-number
 *    medallion) means the band ends inside a word. A band that stops early cuts
 *    the ayah (the 2:30 defect: line 3 stopped 126px short of «تعلمون»); a band
 *    that runs on takes a letter from the next ayah.
 * 2. number      — no highlight pixel inside an ayah-number medallion.
 * 3. coverage    — the share of the ayah's own ink on that line that the band
 *    covers; the target is 100%.
 * 4. exclusive   — two ayahs never claim the same stretch of one printed line.
 * 5. present     — every ayah has at least one band.
 *
 * The ink analysis lives in scripts/lib/mushaf-lines.mjs and is shared with the
 * builder, so this measures the built JSON against the page, not against the
 * builder's bookkeeping.
 *
 * Usage:
 *   node scripts/verify-ayah-highlight.mjs               # all pages
 *   node scripts/verify-ayah-highlight.mjs --pages 1 20   # a page range
 *   node scripts/verify-ayah-highlight.mjs --verbose      # every failure
 *   node scripts/verify-ayah-highlight.mjs --file old.json # another build
 *
 * Exit code 1 when any ayah fails.
 * Needs public/quran/pages and sharp.
 */
import fs from "node:fs";
import path from "node:path";
import { analyzePage, loadAlpha, PAGE_W, PAGE_H, RUN_GAP } from "./lib/mushaf-lines.mjs";

const fileAt = process.argv.indexOf("--file");
const FILE = fileAt > -1 ? process.argv[fileAt + 1] : path.join("public", "quran", "ayah-map.json");
const PAGES_DIR = path.join("public", "quran", "pages");

const args = process.argv.slice(2);
const verbose = args.includes("--verbose");
const rangeAt = args.indexOf("--pages");
const from = rangeAt > -1 ? Number(args[rangeAt + 1]) : 1;
const to = rangeAt > -1 ? Number(args[rangeAt + 2]) : 604;

/** One pixel of slack on every edge: the JSON stores 4 decimals (0.32px). */
const EDGE_SLACK = 2;
/** A word gap is a few pixels; ink closer than this to an edge means the band
 *  ends inside a word rather than between two. */
const CUT = RUN_GAP - 2;
/** Coverage an ayah must reach on every line it is printed on. */
const COVERAGE_MIN = 0.995;

const data = JSON.parse(fs.readFileSync(FILE, "utf8"));
console.log(`file: ${FILE}`);

function inkIn(a, band, x0, x1) {
  let n = 0;
  for (let y = band[0]; y < band[1]; y += 1) {
    const row = y * PAGE_W;
    for (let x = Math.max(0, x0); x <= Math.min(PAGE_W - 1, x1); x += 1) if (a[row + x] > 40) n += 1;
  }
  return n;
}

/** Ink columns of a band, medallions excluded. */
function inkCols(a, band, meds) {
  const blocked = new Uint8Array(PAGE_W);
  for (const m of meds) blocked.fill(1, m.x0, m.x1 + 1);
  const ink = new Uint8Array(PAGE_W);
  for (let x = 40; x < PAGE_W - 40; x += 1) {
    if (blocked[x]) continue;
    for (let y = band[0]; y < band[1]; y += 1) {
      if (a[y * PAGE_W + x] > 40) { ink[x] = 1; break; }
    }
  }
  return ink;
}

/** Does the text continue past this column, within a word gap? */
function continues(ink, x, dir) {
  for (let i = 1; i <= CUT; i += 1) {
    const c = x + dir * i;
    if (c < 0 || c >= PAGE_W) return false;
    if (ink[c]) return true;
  }
  return false;
}

const rows = [];
let checked = 0;

for (const n of Object.keys(data.pages).map(Number).filter((p) => p >= from && p <= to).sort((x, y) => x - y)) {
  const a = await loadAlpha(PAGES_DIR, n);
  const lines = analyzePage(a);
  const inkCache = lines.map((l) => inkCols(a, l.band, l.meds));
  const owner = new Map();
  for (const entry of data.pages[String(n)]) {
    for (const r of entry.hl ?? []) {
      const key = `${Math.round(r[1] * PAGE_H)}:${Math.round(r[0] * PAGE_W)}`;
      if (!owner.has(key)) owner.set(key, []);
      owner.get(key).push(`${entry.s}:${entry.a}`);
    }
  }
  for (const entry of data.pages[String(n)]) {
    checked += 1;
    const ref = `${entry.s}:${entry.a}`;
    const hl = entry.hl ?? [];
    if (!hl.length) {
      rows.push({ page: n, ref, kind: "missing", detail: "no highlight rectangle" });
      continue;
    }
    for (const r of hl) {
      const x0 = r[0] * PAGE_W;
      const x1 = r[2] * PAGE_W;
      const yc = ((r[1] + r[3]) / 2) * PAGE_H;
      let li = -1;
      for (let i = 0; i < lines.length; i += 1) {
        if (yc >= lines[i].band[0] && yc <= lines[i].band[1]) { li = i; break; }
      }
      if (li < 0) {
        rows.push({ page: n, ref, kind: "off-line", detail: `band at y ${yc.toFixed(0)} is not a printed line` });
        continue;
      }
      const line = lines[li];
      const ink = inkCache[li];

      /* The stretch of this line that another ayah's band already claims: two
         ayahs can share one printed run when the ornament between them is not
         detectable, and each of them owns its own slice of it. */
      const neighbourBands = [];
      for (const other of data.pages[String(n)]) {
        if (other === entry) continue;
        for (const r2 of other.hl ?? []) {
          const yc2 = ((r2[1] + r2[3]) / 2) * PAGE_H;
          if (yc2 < line.band[0] || yc2 > line.band[1]) continue;
          neighbourBands.push([r2[0] * PAGE_W, r2[2] * PAGE_W]);
        }
      }
      const neighbourAt = (x) => neighbourBands.some(([o0, o1]) => x >= o0 - 2 && x <= o1 + 2);

      /* 1. edges against the ayah's own words */
      const cutLeft =
        continues(ink, Math.round(x0), -1) && !ink[Math.round(x0) - 1] && !neighbourAt(Math.round(x0) - 1);
      const cutRight =
        continues(ink, Math.round(x1), 1) && !ink[Math.round(x1) + 1] && !neighbourAt(Math.round(x1) + 1);
      if (cutLeft) {
        rows.push({ page: n, ref, kind: "start-late", detail: `line y${line.band[0]}: starts at x${x0.toFixed(0)}, its text runs on to the left` });
      }
      if (cutRight) {
        rows.push({ page: n, ref, kind: "end-early", detail: `line y${line.band[0]}: ends at x${x1.toFixed(0)}, its text runs on to the right` });
      }

      /* 2. the ayah number */
      for (const m of line.meds) {
        if (x1 > m.x0 + EDGE_SLACK && x0 < m.x1 - EDGE_SLACK) {
          rows.push({ page: n, ref, kind: "ornament", detail: `band x${x0.toFixed(0)}-${x1.toFixed(0)} reaches the medallion at x${m.x0}-${m.x1}` });
        }
      }

      /* 3. coverage: the ayah's own text on this line is the ink run the band
         sits in (between medallions and wide gaps); the band must cover it. */
      const cx = Math.round((x0 + x1) / 2);
      let rx0 = cx;
      let rx1 = cx;
      while (rx0 > 40 && continues(ink, rx0, -1)) {
        rx0 -= 1;
        while (rx0 > 40 && !ink[rx0]) rx0 -= 1;
      }
      while (rx1 < PAGE_W - 41 && continues(ink, rx1, 1)) {
        rx1 += 1;
        while (rx1 < PAGE_W - 41 && !ink[rx1]) rx1 += 1;
      }
      let runInk = 0;
      let hitInk = 0;
      for (let x = rx0; x <= rx1; x += 1) {
        if (!ink[x]) continue;
        const mine = x >= Math.round(x0) - EDGE_SLACK && x <= Math.round(x1) + EDGE_SLACK;
        const theirs = neighbourBands.some(([o0, o1]) => x >= o0 - EDGE_SLACK && x <= o1 + EDGE_SLACK && !mine);
        if (theirs) continue;
        runInk += 1;
        if (mine) hitInk += 1;
      }
      if (runInk > 0) {
        const cov = hitInk / runInk;
        if (cov < COVERAGE_MIN) {
          rows.push({ page: n, ref, kind: "coverage", detail: `line y${line.band[0]}: covers ${(cov * 100).toFixed(1)}% of its text (x${rx0}-${rx1}, band x${x0.toFixed(0)}-${x1.toFixed(0)})` });
        }
      }

      /* 4. exclusivity: another ayah must not draw on the same stretch */
      const key = `${Math.round(r[1] * PAGE_H)}:${Math.round(r[0] * PAGE_W)}`;
      const others = (owner.get(key) ?? []).filter((x) => x !== ref);
      if (others.length) rows.push({ page: n, ref, kind: "shared", detail: `same stretch as ${others.join(", ")}` });
    }
  }
}

const byKind = {};
for (const r of rows) byKind[r.kind] = (byKind[r.kind] ?? 0) + 1;
const failing = new Set(rows.map((r) => r.ref)).size;

console.log(`ayahs checked: ${checked}`);
console.log(`ayahs failing: ${failing}`);
console.log(`findings: ${rows.length}`);
for (const [kind, count] of Object.entries(byKind).sort((p, q) => q[1] - p[1])) console.log(`  ${kind}: ${count}`);
if (rows.length) {
  const show = verbose ? rows : rows.slice(0, 15);
  console.log("examples:");
  for (const r of show) console.log(`  page ${r.page} ${r.ref} [${r.kind}] ${r.detail}`);
}
if (rows.length) process.exitCode = 1;
