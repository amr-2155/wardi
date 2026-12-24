#!/usr/bin/env node
/**
 * Builds the full-line highlight rectangles ("hl") in public/quran/ayah-map.json
 * for every ayah of the mushaf (6,236).
 *
 * 1.0.16, round 2 — the fix
 * -------------------------
 * The first pass clipped each highlight to the ayah's *tap* rectangle. Those
 * rectangles come from the quran-svg page geometry, and at a line end that
 * geometry can hand an ayah's last word to the next ayah: on page 6 the third
 * line of 2:30 stopped 126px short of its own last word («تعلمون») because the
 * tap map gave that strip to 2:31.
 *
 * "hl" is now built from the page raster, not from the boxes:
 *   - a printed line's ink is split into text segments by the ayah-number
 *     medallions (and by wide gaps), so a segment runs from one medallion — or
 *     the page margin — to the next (scripts/lib/mushaf-lines.mjs);
 *   - each tap box is matched to the segment that carries its ink, and that
 *     segment, the ayah's own printed words on that line, is the highlight's
 *     horizontal extent: full coverage edge to edge, never into the ayah number
 *     and never into the next ayah's first letter;
 *   - when two ayahs' boxes fall in one segment (the 2:30 case) the segment
 *     belongs to the ayah whose box covers more of its ink, and the other ayah
 *     has no segment on that line;
 *   - the vertical extent is the segment's own ink rows, so the box covers the
 *     whole printed line and stops at the gap before the next one.
 *
 * Usage:
 *   node scripts/build-ayah-highlight.mjs                # build, all pages
 *   node scripts/build-ayah-highlight.mjs --pages 1 20    # a page range
 *   node scripts/build-ayah-highlight.mjs --dry           # report, write nothing
 *
 * Needs public/quran/pages (scripts/download-pages.mjs) and sharp.
 * Verify with scripts/verify-ayah-highlight.mjs.
 */
import fs from "node:fs";
import path from "node:path";
import { analyzePage, loadAlpha, PAGE_W, PAGE_H } from "./lib/mushaf-lines.mjs";

const FILE = path.join("public", "quran", "ayah-map.json");
const PAGES_DIR = path.join("public", "quran", "pages");

const args = process.argv.slice(2);
const dry = args.includes("--dry");
const rangeAt = args.indexOf("--pages");
const from = rangeAt > -1 ? Number(args[rangeAt + 1]) : 1;
const to = rangeAt > -1 ? Number(args[rangeAt + 2]) : 604;

const data = JSON.parse(fs.readFileSync(FILE, "utf8"));

function inkIn(a, band, x0, x1) {
  let n = 0;
  for (let y = band[0]; y < band[1]; y += 1) {
    const row = y * PAGE_W;
    for (let x = Math.max(0, x0); x <= Math.min(PAGE_W - 1, x1); x += 1) if (a[row + x] > 40) n += 1;
  }
  return n;
}

function buildPage(a, page, list) {
  const lines = analyzePage(a);
  const claims = [];
  list.forEach((entry, index) => {
    for (const rect of entry.r) {
      const bx0 = Math.max(0, Math.floor(rect[0] * PAGE_W));
      const bx1 = Math.min(PAGE_W - 1, Math.ceil(rect[2] * PAGE_W));
      const yc = ((rect[1] + rect[3]) / 2) * PAGE_H;
      /* The printed line whose band holds the box's centre. */
      let line = null;
      for (const l of lines) if (yc >= l.band[0] && yc <= l.band[1]) { line = l; break; }
      if (!line) {
        let bd = Infinity;
        for (const l of lines) {
          const d = Math.abs((l.band[0] + l.band[1]) / 2 - yc);
          if (d < bd) { bd = d; line = l; }
        }
      }
      if (!line || !line.segs.length) continue;
      let seg = null;
      let segInk = 0;
      for (const s of line.segs) {
        const n = inkIn(a, line.band, Math.max(bx0, s.x0), Math.min(bx1, s.x1));
        if (n > segInk) { segInk = n; seg = s; }
      }
      if (!seg || !segInk) continue;
      claims.push({ index, line, seg, segInk });
    }
  });

  /* One segment belongs to one ayah: the one whose box covers most of its ink. */
  const bySeg = new Map();
  for (const c of claims) {
    const key = `${c.line.band[0]}:${c.seg.x0}`;
    const cur = bySeg.get(key);
    if (!cur || c.segInk > cur.segInk) bySeg.set(key, c);
  }
  const perAyah = new Map();
  for (const c of bySeg.values()) {
    const arr = perAyah.get(c.index) ?? [];
    arr.push(c);
    perAyah.set(c.index, arr);
  }

  const changed = [];
  let built = 0;
  list.forEach((entry, index) => {
    const segs = (perAyah.get(index) ?? []).sort((p, q) => p.line.band[0] - q.line.band[0]);
    if (!segs.length) return;
    const next = segs.map(({ seg }) => [
      +(seg.x0 / PAGE_W).toFixed(4),
      +(seg.y0 / PAGE_H).toFixed(4),
      +(seg.x1 / PAGE_W).toFixed(4),
      +(seg.y1 / PAGE_H).toFixed(4),
    ]);
    const before = JSON.stringify(entry.hl ?? null);
    if (before !== JSON.stringify(next)) changed.push({ ref: `${entry.s}:${entry.a}`, before, after: JSON.stringify(next) });
    entry.hl = next;
    built += 1;
  });
  return { built, changed };
}

async function main() {
  const pages = Object.keys(data.pages)
    .map(Number)
    .filter((n) => n >= from && n <= to)
    .sort((x, y) => x - y);
  let built = 0;
  const changed = [];
  for (const n of pages) {
    const a = await loadAlpha(PAGES_DIR, n);
    const res = buildPage(a, n, data.pages[String(n)]);
    built += res.built;
    for (const c of res.changed) changed.push({ page: n, ...c });
    if (pages.length > 30 && (n - from + 1) % 50 === 0) process.stderr.write(`  ... ${n - from + 1}/${pages.length} pages\n`);
  }
  if (!dry) fs.writeFileSync(FILE, JSON.stringify(data));
  console.log(`${dry ? "dry run: " : ""}built "hl" for ${built} ayahs across ${pages.length} pages`);
  console.log(`rectangles changed vs the previous build: ${changed.length}`);
  for (const ref of ["2:30", "2:31", "1:1"]) {
    const c = changed.find((x) => x.ref === ref);
    if (c) console.log(`  page ${c.page} ${ref}\n    was ${c.before}\n    now ${c.after}`);
  }
  for (const c of changed.slice(0, 6)) console.log(`  first: page ${c.page} ${c.ref} was ${c.before} now ${c.after}`);
}

await main();
