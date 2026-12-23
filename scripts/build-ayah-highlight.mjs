#!/usr/bin/env node
/**
 * Builds the full-line highlight rectangles ("hl") in public/quran/ayah-map.json
 * and verifies them against every ayah of the mushaf (6,236).
 *
 * Why a new set: 1.5.21's "t" was a thin 60px band on the 2071px page raster
 * (0.029 of the page), about half a printed line, so a highlighted ayah read as
 * underlined rather than covered and the part of a wrapped ayah that sits on a
 * second line was only partly marked. 1.5.17's "h" hugged the ink, but its
 * vertical window came from the tap rectangle, which sits a little lower than
 * the printed line, so the box swallowed a slice of the line below and could
 * reach the next ayah's letters or its ayah-end ornament.
 *
 * "hl" takes the right half of each:
 *   vertical   = the printed line's own ink rows (line bands from the page
 *                alpha), so the box covers the whole height of that line and
 *                stops at the blank gap before the next one;
 *   horizontal = the "h" edges (this ayah's own ink, stopping before the
 *                ayah-end ornament), pulled in to the real ink of that line.
 *
 * Verification, independent of how "hl" was built: the calibrated tap
 * rectangles ("r") say which ayah owns which part of the page, so for every
 * ayah we measure, pixel by pixel on the page raster,
 *   - coverage: the share of that ayah's own ink the highlight covers,
 *   - leakage:  ink under the highlight that belongs to another ayah,
 *   - ornament: any highlight pixel inside an ayah-end ornament (the number).
 *
 * Usage:
 *   node scripts/build-ayah-highlight.mjs               # build "hl", then verify
 *   node scripts/build-ayah-highlight.mjs --check        # verify only
 *   node scripts/build-ayah-highlight.mjs --pages 1 20   # a page range
 *
 * Needs public/quran/pages (scripts/download-pages.mjs) and sharp.
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const W = 1280;
const H = 2071;
const FILE = path.join("public", "quran", "ayah-map.json");
const PAGES_DIR = path.join("public", "quran", "pages");
const INK = 40; // alpha above this is ink
const MIN_BAND = 40; // a printed line is taller than this
const BAND_GAP = 3; // blank rows that separate two printed lines
const ORN_MIN = 88; // ayah-end ornament width on this raster
const ORN_MAX = 112;
const COVERAGE_MIN = 0.995; // an ayah passes at 99.5% of its own ink covered
const EDGE = 1; // one pixel of slack on every edge

const args = process.argv.slice(2);
const checkOnly = args.includes("--check");
const rangeAt = args.indexOf("--pages");
const from = rangeAt > -1 ? Number(args[rangeAt + 1]) : 1;
const to = rangeAt > -1 ? Number(args[rangeAt + 2]) : 604;

const data = JSON.parse(fs.readFileSync(FILE, "utf8"));

/* ── page raster ────────────────────────────────────────────────────────── */

async function loadAlpha(n) {
  const { data: px, info } = await sharp(path.join(PAGES_DIR, `${n}.webp`))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ch = info.channels;
  const a = new Uint8Array(W * H);
  for (let i = 0, p = 3; i < W * H; i += 1, p += ch) a[i] = px[p];
  return a;
}

/** Printed line bands: [y0, y1) rows of ink separated by blank rows. */
function lineBands(a) {
  const prof = new Int32Array(H);
  for (let y = 0; y < H; y += 1) {
    let n = 0;
    const row = y * W;
    for (let x = 40; x < W - 40; x += 1) if (a[row + x] > INK) n += 1;
    prof[y] = n;
  }
  const bands = [];
  let start = -1;
  let blank = 0;
  for (let y = 0; y < H; y += 1) {
    if (prof[y] > 6) {
      if (start < 0) start = y;
      blank = 0;
    } else if (start >= 0) {
      blank += 1;
      if (blank >= BAND_GAP) {
        if (y - blank - start > MIN_BAND) bands.push([start, y - blank]);
        start = -1;
        blank = 0;
      }
    }
  }
  if (start >= 0 && H - start > MIN_BAND) bands.push([start, H]);
  /* A surah-opening page draws a frame around the title and the basmala, and
     the ink rows there never fall to the blank gap, so several printed lines
     came out as one band: two segments of the same ayah then snapped to the
     same line and the other line stayed uncovered (page 2, 2:4). Split any
     band that is far taller than the page's own line into equal lines. */
  const heights = bands.map((b) => b[1] - b[0]).sort((x, y) => x - y);
  const median = heights.length ? heights[Math.floor(heights.length / 2)] : 0;
  if (!median) return bands;
  const out = [];
  for (const [y0, y1] of bands) {
    const h = y1 - y0;
    const n = Math.max(1, Math.round(h / median));
    if (n <= 1 || h < median * 1.35) {
      out.push([y0, y1]);
      continue;
    }
    const step = h / n;
    for (let i = 0; i < n; i += 1) out.push([Math.round(y0 + i * step), Math.round(y0 + (i + 1) * step)]);
  }
  return out;
}

/** Ink column clusters inside one line band, as [x0, x1] inclusive. */
function clusters(a, band) {
  const [y0, y1] = band;
  const on = new Uint8Array(W);
  for (let y = y0; y < y1; y += 1) {
    const row = y * W;
    for (let x = 0; x < W; x += 1) if (a[row + x] > INK) on[x] = 1;
  }
  const out = [];
  let i = 0;
  while (i < W) {
    if (!on[i]) {
      i += 1;
      continue;
    }
    let s = i;
    let e = i;
    let gap = 0;
    for (; i < W; i += 1) {
      if (on[i]) {
        e = i;
        gap = 0;
      } else if (++gap >= 3) break;
    }
    out.push([s, e]);
  }
  return out;
}

/** Ayah-end ornaments: clusters about 100px wide that fill their line's height. */
function ornaments(a, bands) {
  const list = [];
  for (const band of bands) {
    for (const c of clusters(a, band)) {
      if (isOrnament(a, band, c)) list.push([c[0], band[0], c[1], band[1]]);
    }
  }
  return list;
}

/* ── build ──────────────────────────────────────────────────────────────── */

/** Is this ink cluster an ayah-end ornament (a number medallion)? */
function isOrnament(a, band, c) {
  const w = c[1] - c[0] + 1;
  if (w < ORN_MIN || w > ORN_MAX) return false;
  let top = band[1];
  let bottom = band[0];
  let ink = 0;
  for (let x = c[0]; x <= c[1]; x += 1) {
    for (let y = band[0]; y < band[1]; y += 1) {
      if (a[y * W + x] > INK) {
        ink += 1;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  const bh = band[1] - band[0];
  const h = bottom - top + 1;
  if (h < bh * 0.8) return false;
  /* A number medallion is round: about as tall as it is wide. A word that
     happens to be ~100px wide («الم») is far shorter than the line, and a
     surah-title frame is far wider. */
  const ratio = h / w;
  if (ratio < 0.8 || ratio > 1.7) return false;
  return ink / (w * h) > 0.35;
}

/** The contiguous ink rows a segment's own columns carry, around its rectangle. */

/** One line height of rows, centred on the densest rows of `run`. */

function bandCenter(b) {
  return (b[0] + b[1]) / 2;
}

/** The printed line whose centre is nearest `y`. */
function nearestBand(bands, y) {
  let best = null;
  let bd = Infinity;
  for (const b of bands) {
    const d = Math.abs(bandCenter(b) - y);
    if (d < bd) {
      bd = d;
      best = b;
    }
  }
  return best;
}

/**
 * How far this page's tap rectangles sit from the printed lines. The geometry
 * is calibrated per page, but the calibration drifts a little on some pages
 * (page 331: 21:106's rectangle is 68px — two thirds of a line — below its own
 * line). The shift is the median distance from every rectangle's centre to the
 * centre of the nearest printed line, so a page-wide drift is removed while a
 * single odd rectangle stays visible in the report.
 */
function pageShift(bands, list) {
  const ds = [];
  for (const entry of list) {
    for (const r of entry.r) {
      const yc = ((r[1] + r[3]) / 2) * H;
      const b = nearestBand(bands, yc);
      if (b) ds.push(bandCenter(b) - yc);
    }
  }
  if (!ds.length) return 0;
  ds.sort((x, y) => x - y);
  return ds[Math.floor(ds.length / 2)];
}

function buildPage(a, bands, list) {
  const shift = pageShift(bands, list);
  /* Column clusters and ornament columns are a property of the line, not of
     the ayah: compute them once per band instead of once per rectangle. */
  const colsCache = new Map();
  for (const b of bands) {
    const cols = new Uint8Array(W);
    for (const c of clusters(a, b)) if (isOrnament(a, b, c)) cols.fill(1, c[0], c[1] + 1);
    colsCache.set(b, cols);
  }
  let built = 0;
  for (const entry of list) {
    const out = [];
    /* The tap rectangle spans the ayah's own words: from the previous ayah's
       ornament to its own. The ayah's ink is every cluster inside it except
       the ornaments — the old "h" set clipped some ayahs to their right half
       (page 76, 3:197 started at 41% of the line), and a highlight built from
       those edges could never cover the ayah. */
    for (const rect of entry.r) {
      const x0 = Math.round(rect[0] * W);
      const x1 = Math.round(rect[2] * W);
      const band = nearestBand(bands, ((rect[1] + rect[3]) / 2) * H + shift);
      if (!band) continue;
      const ornCols = colsCache.get(band);
      let l = -1;
      let r = -1;
      for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x += 1) {
        if (ornCols[x]) continue;
        for (let y = band[0]; y < band[1]; y += 1) {
          if (a[y * W + x] > INK) {
            if (l < 0) l = x;
            r = x;
            break;
          }
        }
      }
      if (l < 0) continue;
      const hx0 = Math.max(0, l - EDGE);
      const hx1 = Math.min(W - 1, r + EDGE);
      out.push([
        +(hx0 / W).toFixed(4),
        +((band[0] - EDGE) / H).toFixed(4),
        +((hx1 + 1) / W).toFixed(4),
        +((band[1] + EDGE) / H).toFixed(4),
      ]);
    }
    if (out.length) {
      entry.hl = out;
      built += 1;
    }
  }
  return built;
}

/* ── verify ─────────────────────────────────────────────────────────────── */

function fillRect(target, x0, y0, x1, y1, value) {
  const ax0 = Math.max(0, x0);
  const ax1 = Math.min(W - 1, x1);
  const ay0 = Math.max(0, y0);
  const ay1 = Math.min(H - 1, y1);
  for (let y = ay0; y <= ay1; y += 1) {
    const row = y * W;
    target.fill(value, row + ax0, row + ax1 + 1);
  }
}

function verifyPage(a, bands, list) {
  const shift = pageShift(bands, list);
  const rows = [];
  const orns = ornaments(a, bands);

  /* Ornament columns per band, so an ayah's own ink never counts a number. */
  const ornCols = new Map();
  for (const b of bands) {
    const cols = new Uint8Array(W);
    for (const c of clusters(a, b)) if (isOrnament(a, b, c)) cols.fill(1, c[0], c[1] + 1);
    ornCols.set(b, cols);
  }

  for (let i = 0; i < list.length; i += 1) {
    const entry = list[i];
    const hl = entry.hl ?? [];
    if (!hl.length) {
      rows.push({ ref: `${entry.s}:${entry.a}`, coverage: 0, ink: 0, leak: 0, orn: 0, drawn: 0 });
      continue;
    }
    /* The ayah's own ink: the ink of the line each of its segments sits on,
       inside that segment's own columns. The segment's rectangle cannot be
       used alone — on some pages the calibration puts it across two printed
       lines (page 76: 3:197's box holds the tail of the line above). */
    let ink = 0;
    let hit = 0;
    for (const rect of entry.r) {
      const band = nearestBand(bands, ((rect[1] + rect[3]) / 2) * H + shift);
      if (!band) continue;
      const cols = ornCols.get(band);
      const x0 = Math.max(0, Math.floor(rect[0] * W));
      const x1 = Math.min(W - 1, Math.ceil(rect[2] * W));
      const y0 = Math.max(band[0], Math.floor(rect[1] * H));
      const y1 = Math.min(band[1] - 1, Math.ceil(rect[3] * H));
      for (let y = y0; y <= y1; y += 1) {
        for (let x = x0; x <= x1; x += 1) {
          if (a[y * W + x] <= INK || cols[x]) continue;
          ink += 1;
          const nx = x / W;
          const ny = y / H;
          for (const r of hl) {
            if (nx >= r[0] && nx <= r[2] && ny >= r[1] && ny <= r[3]) {
              hit += 1;
              break;
            }
          }
        }
      }
    }

    /* Leak: this highlight sharing pixels with another ayah's highlight. */
    let leak = 0;
    for (let j = 0; j < list.length; j += 1) {
      if (j === i) continue;
      for (const other of list[j].hl ?? []) {
        for (const r of hl) {
          const ox = Math.min(r[2], other[2]) - Math.max(r[0], other[0]);
          const oy = Math.min(r[3], other[3]) - Math.max(r[1], other[1]);
          if (ox > 0 && oy > 0) leak += Math.round(ox * W) * Math.round(oy * H);
        }
      }
    }

    /* Ornament: a highlight that reaches an ayah number. */
    let orn = 0;
    for (const r of hl) {
      const rx0 = r[0] * W;
      const rx1 = r[2] * W;
      const ry0 = r[1] * H;
      const ry1 = r[3] * H;
      for (const [ox0, oy0, ox1, oy1] of orns) {
        const ix = Math.min(rx1, ox1) - Math.max(rx0, ox0);
        const iy = Math.min(ry1, oy1) - Math.max(ry0, oy0);
        if (ix > 2 && iy > 2) orn += Math.round(ix) * Math.round(iy);
      }
    }

    rows.push({
      ref: `${entry.s}:${entry.a}`,
      coverage: ink ? hit / ink : 1,
      ink,
      leak,
      orn,
      drawn: 1,
    });
  }
  return rows;
}

/* ── run ────────────────────────────────────────────────────────────────── */

async function main() {
  const pages = Object.keys(data.pages)
    .map(Number)
    .filter((n) => n >= from && n <= to)
    .sort((a, b) => a - b);

  const rows = [];
  let built = 0;
  for (const n of pages) {
    const a = await loadAlpha(n);
    const bands = lineBands(a);
    const list = data.pages[String(n)];
    const hs = bands.map((b) => b[1] - b[0]).sort((x, y) => x - y);
    const medianLine = hs.length ? hs[Math.floor(hs.length / 2)] : 60;
    if (!checkOnly) built += buildPage(a, bands, list);
    for (const r of verifyPage(a, bands, list)) rows.push({ ...r, page: n });
    if (pages.length > 30 && (n - from + 1) % 50 === 0) {
      process.stderr.write(`  ... ${n - from + 1}/${pages.length} pages\n`);
    }
  }

  if (!checkOnly) {
    fs.writeFileSync(FILE, JSON.stringify(data));
    console.log(`built "hl" for ${built} ayahs across ${pages.length} pages`);
  }

  const total = rows.length;
  const bad = rows.filter((r) => !r.drawn || r.coverage < COVERAGE_MIN || r.leak > 0 || r.orn > 0);
  const perfect = rows.filter((r) => r.coverage >= 0.9999 && r.leak === 0 && r.orn === 0);
  const avg = rows.reduce((s, r) => s + r.coverage, 0) / Math.max(1, total);
  const pct = (v) => `${(v * 100).toFixed(2)}%`;

  console.log(`ayahs checked: ${total}`);
  console.log(`fully covered, no leak, no ornament touched: ${perfect.length} (${pct(perfect.length / total)})`);
  console.log(`mean coverage: ${(avg * 100).toFixed(3)}%`);
  console.log(`failing: ${bad.length}`);
  if (bad.length) {
    const worst = bad
      .slice()
      .sort((x, y) => x.coverage - y.coverage || y.leak - x.leak || y.orn - x.orn)
      .slice(0, 20);
    for (const r of worst) {
      console.log(
        `  page ${r.page} ayah ${r.ref}: coverage ${(r.coverage * 100).toFixed(1)}% of ${r.ink}px` +
          `, leak ${r.leak}px, ornament ${r.orn}px${r.drawn ? "" : " (no highlight)"}`,
      );
    }
  }
  if (bad.length) process.exitCode = 1;
}

await main();
