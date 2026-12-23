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
  return bands;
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
    const bh = band[1] - band[0];
    for (const [x0, x1] of clusters(a, band)) {
      const w = x1 - x0 + 1;
      if (w < ORN_MIN || w > ORN_MAX) continue;
      let top = band[1];
      let bottom = band[0];
      for (let y = band[0]; y < band[1]; y += 1) {
        const row = y * W;
        for (let x = x0; x <= x1; x += 1) {
          if (a[row + x] > INK) {
            if (y < top) top = y;
            if (y > bottom) bottom = y;
          }
        }
      }
      if (bottom - top + 1 < bh * 0.8) continue;
      list.push([x0, band[0], x1, band[1]]);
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

function inkSpan(a, band, x0, x1) {
  let l = -1;
  let r = -1;
  for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x += 1) {
    for (let y = band[0]; y < band[1]; y += 1) {
      if (a[y * W + x] > INK) {
        if (l < 0) l = x;
        r = x;
        break;
      }
    }
  }
  return l < 0 ? null : [l, r];
}

function buildPage(a, bands, list) {
  let built = 0;
  for (const entry of list) {
    const src = entry.h ?? entry.r;
    const out = [];
    for (const rect of src) {
      const x0 = Math.round(rect[0] * W);
      const x1 = Math.round(rect[2] * W);
      const band = nearestBand(bands, ((rect[1] + rect[3]) / 2) * H);
      if (!band) continue;
      const span = inkSpan(a, band, x0, x1);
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
  const rows = [];
  const orns = ornaments(a, bands);
  const orn = new Uint8Array(W * H);
  for (const [x0, y0, x1, y1] of orns) fillRect(orn, x0, y0, x1, y1, 1);

  /* Who owns which part of the page, from the calibrated tap rectangles. */
  const owner = new Int32Array(W * H).fill(-1);
  for (let i = 0; i < list.length; i += 1) {
    for (const r of list[i].r) {
      fillRect(
        owner,
        Math.floor(r[0] * W),
        Math.floor(r[1] * H),
        Math.ceil(r[2] * W),
        Math.ceil(r[3] * H),
        i,
      );
    }
  }

  /* Which pixels each ayah's highlight claims. */
  const hl = new Int32Array(W * H).fill(-1);
  for (let i = 0; i < list.length; i += 1) {
    for (const r of list[i].hl ?? []) {
      fillRect(hl, Math.floor(r[0] * W), Math.floor(r[1] * H), Math.ceil(r[2] * W), Math.ceil(r[3] * H), i);
    }
  }

  const ink = new Float64Array(list.length);
  const hit = new Float64Array(list.length);
  const leak = new Float64Array(list.length);
  const ornHit = new Float64Array(list.length);
  const seen = new Uint8Array(list.length);

  for (let i = 0; i < W * H; i += 1) {
    const o = hl[i];
    const ownerOfPixel = owner[i];
    const isInk = a[i] > INK;
    if (o >= 0) {
      if (orn[i]) ornHit[o] += 1;
      if (isInk) {
        if (ownerOfPixel >= 0 && ownerOfPixel !== o) leak[o] += 1;
        seen[o] = 1;
      }
    }
    if (isInk && ownerOfPixel >= 0 && !orn[i]) {
      ink[ownerOfPixel] += 1;
      if (o === ownerOfPixel) hit[ownerOfPixel] += 1;
    }
  }

  for (let i = 0; i < list.length; i += 1) {
    const entry = list[i];
    const total = ink[i];
    rows.push({
      ref: `${entry.s}:${entry.a}`,
      coverage: total ? hit[i] / total : 1,
      ink: total,
      leak: leak[i],
      orn: ornHit[i],
      drawn: list[i].hl ? 1 : 0,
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
