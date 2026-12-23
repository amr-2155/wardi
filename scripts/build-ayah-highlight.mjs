#!/usr/bin/env node
/**
 * Builds the full-line highlight rectangles ("hl") in public/quran/ayah-map.json
 * and verifies them against every ayah of the mushaf (6,236).
 *
 * Why a new set: 1.5.21's "t" was a thin 60px band on the 2071px page raster
 * (0.029 of the page). That is about half of a printed line, so a highlighted
 * ayah looked underlined rather than covered, and the parts of a wrapped ayah
 * that sit on a second line were only partly marked. 1.5.17's "h" hugged the
 * ink but its vertical window was taken from the tap rectangle, which sits a
 * little lower than the printed line, so the box swallowed a slice of the line
 * below and could touch the next ayah's letters or its ayah-end ornament.
 *
 * "hl" is built from both, correctly:
 *   vertical   = the printed line's own ink rows (line bands detected from the
 *                page alpha), so the box covers the whole line height of that
 *                line and stops at the blank gap before the next one;
 *   horizontal = the "h" edges (the ayah's own ink, stopping before the
 *                ayah-end ornament), pulled in to the real ink of that line.
 *
 * Verification (independent of how "hl" was built): the tap rectangles ("r")
 * are the calibrated geometry of each ayah, so for every ayah we measure
 *   - coverage: the share of that ayah's own ink that the highlight covers,
 *   - leakage:  ink under the highlight that belongs to another ayah,
 *   - ornament: whether the highlight reaches an ayah-end ornament.
 *
 * Usage:
 *   node scripts/build-ayah-highlight.mjs          # build "hl", then verify
 *   node scripts/build-ayah-highlight.mjs --check  # verify only, write nothing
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
const BAND_GAP = 3; // rows of blank that separate two printed lines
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

/* ── page raster helpers ────────────────────────────────────────────────── */

async function loadPage(n) {
  const { data: px, info } = await sharp(path.join(PAGES_DIR, `${n}.webp`))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ch = info.channels;
  const alpha = (x, y) => px[(y * W + x) * ch + 3];
  return { alpha, ch };
}

/** Printed line bands of a page: [y0, y1) rows of ink separated by blank rows. */
function lineBands(alpha) {
  const prof = new Int32Array(H);
  for (let y = 0; y < H; y += 1) {
    let n = 0;
    for (let x = 40; x < W - 40; x += 1) if (alpha(x, y) > INK) n += 1;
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
  return bands;
}

/** Ink column clusters inside one line band: [[x0, x1], ...] (x1 inclusive). */
function clusters(alpha, band) {
  const [y0, y1] = band;
  const on = new Uint8Array(W);
  for (let x = 0; x < W; x += 1) {
    for (let y = y0; y < y1; y += 1) {
      if (alpha(x, y) > INK) {
        on[x] = 1;
        break;
      }
    }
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

/** Ayah-end ornaments: clusters about 100px wide that fill their line. */
function ornaments(alpha, bands) {
  const list = [];
  for (const band of bands) {
    const h = band[1] - band[0];
    for (const [x0, x1] of clusters(alpha, band)) {
      const w = x1 - x0 + 1;
      if (w < ORN_MIN || w > ORN_MAX) continue;
      let top = band[1];
      let bottom = band[0];
      for (let x = x0; x <= x1; x += 1) {
        for (let y = band[0]; y < band[1]; y += 1) {
          if (alpha(x, y) > INK) {
            if (y < top) top = y;
            if (y > bottom) bottom = y;
          }
        }
      }
      /* An ornament is round and tall: it covers most of the line it sits in. */
      if (bottom - top + 1 < h * 0.8) continue;
      list.push({ x0, x1, y0: band[0], y1: band[1] });
    }
  }
  return list;
}

/* ── build ──────────────────────────────────────────────────────────────── */

function nearestBand(bands, yc) {
  let best = null;
  let bd = Infinity;
  for (const b of bands) {
    const d = Math.abs((b[0] + b[1]) / 2 - yc);
    if (d < bd) {
      bd = d;
      best = b;
    }
  }
  return best;
}

function inkSpan(alpha, band, x0, x1) {
  let l = -1;
  let r = -1;
  for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x += 1) {
    let has = false;
    for (let y = band[0]; y < band[1]; y += 1) {
      if (alpha(x, y) > INK) {
        has = true;
        break;
      }
    }
    if (has) {
      if (l < 0) l = x;
      r = x;
    }
  }
  return l < 0 ? null : [l, r];
}

async function buildPage(n, list) {
  const { alpha } = await loadPage(n);
  const bands = lineBands(alpha);
  let built = 0;
  for (const entry of list) {
    const src = entry.h ?? entry.r;
    const out = [];
    for (const rect of src) {
      const x0 = Math.round(rect[0] * W);
      const x1 = Math.round(rect[2] * W);
      const yc = ((rect[1] + rect[3]) / 2) * H;
      const band = nearestBand(bands, yc);
      if (!band) continue;
      const span = inkSpan(alpha, band, x0, x1);
      if (!span) continue;
      const hx0 = Math.max(0, Math.min(x0, span[0]) - EDGE);
      const hx1 = Math.min(W - 1, Math.max(x1, span[1]) + EDGE);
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

function covered(rects, x, y) {
  for (const r of rects) if (x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]) return true;
  return false;
}

async function verifyPage(n, list) {
  const { alpha } = await loadPage(n);
  const bands = lineBands(alpha);
  const orns = ornaments(alpha, bands);
  const rows = [];
  for (const entry of list) {
    const hl = entry.hl;
    const ref = `${entry.s}:${entry.a}`;
    if (!hl || !hl.length) {
      rows.push({ ref, page: n, coverage: 0, leak: 0, orn: 0, reason: "no highlight" });
      continue;
    }
    /* The ayah's own ink, from its calibrated tap rectangles (independent of
       how "hl" was built), minus the ayah-end ornaments that live inside them. */
    let total = 0;
    let hit = 0;
    const own = [];
    for (const rect of entry.r) {
      const x0 = Math.floor(rect[0] * W);
      const x1 = Math.ceil(rect[2] * W);
      const y0 = Math.floor(rect[1] * H);
      const y1 = Math.ceil(rect[3] * H);
      own.push([x0, y0, x1, y1]);
      for (let y = y0; y <= y1 && y < H; y += 1) {
        for (let x = x0; x <= x1 && x < W; x += 1) {
          if (alpha(x, y) <= INK) continue;
          let inOrn = false;
          for (const o of orns) {
            if (x >= o.x0 - 2 && x <= o.x1 + 2 && y >= o.y0 && y <= o.y1) {
              inOrn = true;
              break;
            }
          }
          if (inOrn) continue;
          total += 1;
          if (covered(hl, x / W, y / H)) hit += 1;
        }
      }
    }
    /* Leakage: ink under this highlight that sits inside another ayah's tap
       rectangle and outside this one's. */
    let leak = 0;
    for (const rect of hl) {
      const x0 = Math.floor(rect[0] * W);
      const x1 = Math.ceil(rect[2] * W);
      const y0 = Math.floor(rect[1] * H);
      const y1 = Math.ceil(rect[3] * H);
      for (let y = y0; y <= y1 && y < H; y += 1) {
        for (let x = x0; x <= x1 && x < W; x += 1) {
          if (alpha(x, y) <= INK) continue;
          const inOwn = own.some((r) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3]);
          if (inOwn) continue;
          for (const other of list) {
            if (other === entry) continue;
            if (
              other.r.some((r) => {
                const ox0 = Math.floor(r[0] * W);
                const ox1 = Math.ceil(r[2] * W);
                const oy0 = Math.floor(r[1] * H);
                const oy1 = Math.ceil(r[3] * H);
                return x >= ox0 && x <= ox1 && y >= oy0 && y <= oy1;
              })
            ) {
              leak += 1;
              break;
            }
          }
        }
      }
    }
    /* Ornament: a highlight that reaches into an ayah number. */
    let orn = 0;
    for (const rect of hl) {
      const x0 = rect[0] * W;
      const x1 = rect[2] * W;
      const y0 = rect[1] * H;
      const y1 = rect[3] * H;
      for (const o of orns) {
        if (x1 > o.x0 + 2 && x0 < o.x1 - 2 && y1 > o.y0 && y0 < o.y1) orn += 1;
      }
    }
    rows.push({
      ref,
      page: n,
      coverage: total ? hit / total : 1,
      ink: total,
      leak,
      orn,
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

  if (!checkOnly) {
    let built = 0;
    for (const n of pages) built += await buildPage(n, data.pages[String(n)]);
    fs.writeFileSync(FILE, JSON.stringify(data));
    console.log(`built "hl" for ${built} ayahs across ${pages.length} pages`);
  }

  const rows = [];
  for (const n of pages) rows.push(...(await verifyPage(n, data.pages[String(n)])));

  const total = rows.length;
  const bad = rows.filter((r) => r.coverage < COVERAGE_MIN || r.leak > 0 || r.orn > 0);
  const perfect = rows.filter((r) => r.coverage >= 0.9999 && r.leak === 0 && r.orn === 0);
  const avg = rows.reduce((a, r) => a + r.coverage, 0) / Math.max(1, total);

  console.log(`ayahs checked: ${total}`);
  console.log(`fully covered, no leak, no ornament: ${perfect.length} (${((perfect.length / total) * 100).toFixed(2)}%)`);
  console.log(`mean coverage: ${(avg * 100).toFixed(3)}%`);
  console.log(`failing (coverage < ${(COVERAGE_MIN * 100).toFixed(1)}%, any leak, any ornament): ${bad.length}`);
  if (bad.length) {
    const examples = bad
      .slice()
      .sort((a, b) => a.coverage - b.coverage || b.leak - a.leak || b.orn - a.orn)
      .slice(0, 20);
    for (const r of examples) {
      console.log(
        `  page ${r.page} ayah ${r.ref}: coverage ${(r.coverage * 100).toFixed(1)}%` +
          `${r.ink ? ` of ${r.ink}px` : ""}, leak ${r.leak}px, ornaments ${r.orn}` +
          `${r.reason ? ` (${r.reason})` : ""}`,
      );
    }
  }
  const low = rows.filter((r) => r.coverage < 0.9);
  if (low.length) console.log(`below 90% coverage: ${low.length}`);
  if (bad.length) process.exitCode = 1;
}

await main();
