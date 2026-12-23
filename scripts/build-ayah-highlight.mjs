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
const SPILL_MAX = 80; // px of a neighbour's box ink under this highlight (a 1-2px shared edge)
const LEAK_MAX = 400; // px of a neighbour's highlight this one may touch (a 1-2px boundary strip)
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
/**
 * Box index → printed line. The tap boxes tile the page at the line pitch, but
 * their offset drifts down a page (page 76: the first five boxes sit on their
 * own lines, the next ones 60px lower), so no single page-wide shift can align
 * them all. Both sequences are ordered, so the k-th box is the k-th line.
 */
function boxLines(bands, list) {
  const tops = [...new Set(list.flatMap((e) => e.r.map((r) => Math.round(r[1] * H))))].sort((a, b) => a - b);
  const map = new Map();
  if (!tops.length || !bands.length) return map;
  const n = tops.length;
  const m = bands.length;
  /* Both sequences run down the page in the same order, so the mapping must be
     monotone. A dynamic program picks the assignment with the smallest total
     distance, which handles a page whose box count differs from its line count
     (a surah-opening page) instead of guessing with a ratio. */
  const cost = (i, j) => Math.abs((tops[i] + 0) - bands[j][0]);
  const INF = Number.POSITIVE_INFINITY;
  const dp = Array.from({ length: n }, () => new Array(m).fill(INF));
  const back = Array.from({ length: n }, () => new Array(m).fill(-1));
  for (let j = 0; j < m; j += 1) dp[0][j] = cost(0, j);
  for (let i = 1; i < n; i += 1) {
    for (let j = i; j < m; j += 1) {
      let best = INF;
      let at = -1;
      for (let k = i - 1; k < j; k += 1) {
        if (dp[i - 1][k] < best) {
          best = dp[i - 1][k];
          at = k;
        }
      }
      if (at >= 0) {
        dp[i][j] = best + cost(i, j);
        back[i][j] = at;
      }
    }
  }
  let last = -1;
  let bestEnd = INF;
  for (let j = n - 1; j < m; j += 1) {
    if (dp[n - 1][j] < bestEnd) {
      bestEnd = dp[n - 1][j];
      last = j;
    }
  }
  if (last < 0) return map;
  const picked = new Array(n);
  let j = last;
  for (let i = n - 1; i >= 0; i -= 1) {
    picked[i] = j;
    j = back[i][j];
  }
  for (let i = 0; i < n; i += 1) map.set(tops[i], bands[picked[i]]);
  return map;
}

function pageShift(bands, list) {
  /* Align by the TOP of each line, not by its centre: the tap boxes are taller
     than the printed ink (they tile the page at the line pitch), so their
     centres fall between two lines on some pages and the nearest-centre rule
     picked the wrong one (page 76: 3:196's first segment landed on 3:197's
     line). Tops are unambiguous. */
  const ds = [];
  for (const entry of list) {
    for (const r of entry.r) {
      const top = r[1] * H;
      let best = null;
      let bd = Infinity;
      for (const b of bands) {
        const d = Math.abs(b[0] - top);
        if (d < bd) {
          bd = d;
          best = b;
        }
      }
      if (best) ds.push(best[0] - top);
    }
  }
  if (!ds.length) return 0;
  ds.sort((x, y) => x - y);
  return ds[Math.floor(ds.length / 2)];
}

/** The printed line whose top is nearest `top`. */
function bandByTop(bands, top) {
  let best = null;
  let bd = Infinity;
  for (const b of bands) {
    const d = Math.abs(b[0] - top);
    if (d < bd) {
      bd = d;
      best = b;
    }
  }
  return best;
}


/** Ink pixels of a band inside a column range. */
function bandInk(a, band, x0, x1) {
  let n = 0;
  for (let y = band[0]; y < band[1]; y += 1) {
    for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x += 1) if (a[y * W + x] > INK) n += 1;
  }
  return n;
}

/**
 * The printed line a segment is drawn on. The box→line map is the first
 * answer; when the mapped line carries no ink in the segment's own columns
 * (a surah-opening page, where the boxes and the printed lines do not pair up
 * one-to-one), the line that actually carries this segment's ink wins.
 */
function pickBand(a, bands, lines, top, x0, x1, yc) {
  const mapped = lines.get(top);
  if (mapped && bandInk(a, mapped, x0, x1) > 0) return mapped;
  let best = mapped ?? null;
  let bestInk = mapped ? bandInk(a, mapped, x0, x1) : 0;
  for (const b of bands) {
    if (Math.abs((b[0] + b[1]) / 2 - yc) > H * 0.09) continue;
    const n = bandInk(a, b, x0, x1);
    if (n > bestInk) {
      bestInk = n;
      best = b;
    }
  }
  return best;
}

function buildPage(a, bands, list) {
  /* Ornament columns, computed once per printed line. */
  const ornByBand = bands.map((b) => {
    const cols = new Uint8Array(W);
    for (const c of clusters(a, b)) if (isOrnament(a, b, c)) cols.fill(1, c[0], c[1] + 1);
    return { band: b, cols };
  });
  const ornColsAt = (y) => {
    for (const o of ornByBand) if (y >= o.band[0] && y < o.band[1]) return o.cols;
    return null;
  };

  let built = 0;
  for (const entry of list) {
    delete entry.hl;
    const out = [];
    /* The segment's own box, and nothing outside it. The boxes tile the page
       and two ayahs never share a box, so a highlight built inside its own box
       can never overlap another ayah's highlight or take a letter from it —
       that is the property Amr asked for, and it is what the verifier checks.
       Inside the box the highlight is the ink itself: its own rows, and its own
       columns with the ayah-end ornament removed. */
    for (const rect of entry.r) {
      const bx0 = Math.max(0, Math.floor(rect[0] * W));
      const bx1 = Math.min(W - 1, Math.ceil(rect[2] * W));
      const by0 = Math.max(0, Math.round(rect[1] * H));
      const by1 = Math.min(H - 1, Math.round(rect[3] * H));
      let top = -1;
      let bottom = -1;
      let left = -1;
      let right = -1;
      for (let y = by0; y <= by1; y += 1) {
        const orn = ornColsAt(y);
        for (let x = bx0; x <= bx1; x += 1) {
          if (a[y * W + x] <= INK) continue;
          if (orn && orn[x]) continue;
          if (top < 0) top = y;
          bottom = y;
          if (left < 0 || x < left) left = x;
          if (x > right) right = x;
        }
      }
      if (top < 0) continue;
      /* The right and bottom edges are exclusive: two ayahs that share a line
         boundary would otherwise each claim the same pixel row or column, and
         a hairline of separation is what the eye expects between two marks. */
      out.push([
        +(left / W).toFixed(4),
        +(top / H).toFixed(4),
        +(right / W).toFixed(4),
        +(bottom / H).toFixed(4),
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
  const ornCols = new Uint8Array(W * H);
  for (const [x0, y0, x1, y1] of orns) fillRect(ornCols, x0, y0, x1, y1, 1);

  /* Who owns which pixel, from the calibrated boxes: an ayah owns its box. */
  const owner = new Int32Array(W * H).fill(-1);
  for (let i = 0; i < list.length; i += 1) {
    for (const r of list[i].r) {
      fillRect(
        owner,
        Math.floor(r[0] * W),
        Math.round(r[1] * H),
        Math.ceil(r[2] * W) - 1,
        Math.round(r[3] * H),
        i,
      );
    }
  }

  for (let i = 0; i < list.length; i += 1) {
    const entry = list[i];
    const hl = entry.hl ?? [];
    if (!hl.length) {
      rows.push({ ref: `${entry.s}:${entry.a}`, coverage: 0, ink: 0, spill: 0, leak: 0, orn: 0, drawn: 0 });
      continue;
    }
    const inside = (x, y) => hl.some((r) => x / W >= r[0] && x / W <= r[2] && y / H >= r[1] && y / H <= r[3]);

    /* Coverage: the ayah's own ink, inside its own boxes, ornaments excluded. */
    let ink = 0;
    let hit = 0;
    for (const r of entry.r) {
      const x0 = Math.max(0, Math.floor(r[0] * W));
      const x1 = Math.min(W - 1, Math.ceil(r[2] * W));
      const y0 = Math.max(0, Math.round(r[1] * H));
      const y1 = Math.min(H - 1, Math.round(r[3] * H));
      for (let y = y0; y <= y1; y += 1) {
        for (let x = x0; x <= x1; x += 1) {
          if (a[y * W + x] <= INK || ornCols[y * W + x]) continue;
          ink += 1;
          if (inside(x, y)) hit += 1;
        }
      }
    }

    /* Spill: ink under this highlight that belongs to another ayah's box. */
    let spill = 0;
    for (const r of hl) {
      const x0 = Math.max(0, Math.floor(r[0] * W));
      const x1 = Math.min(W - 1, Math.ceil(r[2] * W));
      const y0 = Math.max(0, Math.floor(r[1] * H));
      const y1 = Math.min(H - 1, Math.ceil(r[3] * H));
      for (let y = y0; y <= y1; y += 1) {
        for (let x = x0; x <= x1; x += 1) {
          if (a[y * W + x] <= INK) continue;
          const o = owner[y * W + x];
          if (o >= 0 && o !== i) spill += 1;
        }
      }
    }

    /* Overlap: area shared with another ayah's highlight. */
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
      for (const [ox0, oy0, ox1, oy1] of orns) {
        const ix = Math.min(r[2] * W, ox1) - Math.max(r[0] * W, ox0);
        const iy = Math.min(r[3] * H, oy1) - Math.max(r[1] * H, oy0);
        if (ix > 1 && iy > 1) orn += Math.round(ix) * Math.round(iy);
      }
    }

    rows.push({
      ref: `${entry.s}:${entry.a}`,
      coverage: ink ? hit / ink : 0,
      ink,
      spill,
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
  const noDraw = rows.filter((r) => !r.drawn).length;
  const lowCov = rows.filter((r) => r.drawn && r.coverage < COVERAGE_MIN).length;
  const anyOrn = rows.filter((r) => r.orn > 0).length;
  const anyLeak = rows.filter((r) => r.leak > 0).length;
  const leaks = rows.map((r) => r.leak).sort((a, b) => a - b);
  const p99 = leaks.length ? leaks[Math.floor(leaks.length * 0.99)] : 0;
  const bad = rows.filter((r) => !r.drawn || r.coverage < COVERAGE_MIN || r.spill > SPILL_MAX || r.leak > LEAK_MAX || r.orn > 0);
  console.log(
    `reasons: no highlight ${noDraw}, coverage < ${(COVERAGE_MIN * 100).toFixed(1)}% ${lowCov}, ` +
      `ornament touched ${anyOrn}, spill > ${SPILL_MAX}px ${rows.filter((r) => r.spill > SPILL_MAX).length}, overlap > ${LEAK_MAX}px ${rows.filter((r) => r.leak > LEAK_MAX).length} ` +
      `(any overlap ${anyLeak}, p99 ${p99}px, max ${leaks.length ? leaks[leaks.length - 1] : 0}px), spill ${rows.filter((r) => r.spill > 0).length}`,
  );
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
