/**
 * Independent verification of the ayah highlight.
 *
 * The other verifier asks the same map the app draws from whether it agrees
 * with itself. This one never reads the map's geometry as truth: it derives
 * the ayah boundaries from the printed page itself.
 *
 *   1. The page raster is analysed for ayah-number medallions (the ringed
 *      ornaments), from pixels only.
 *   2. The medallions are put in reading order (line by line, right to left)
 *      and matched one-to-one with the page's ayahs taken from the pagination
 *      metadata (`ayah-meta.json`, Al Quran Cloud), not from `ayah-map.json`.
 *   3. Every ink pixel on the page is labelled with the ayah it belongs to by
 *      walking the reading order and switching ayah after each medallion.
 *   4. Each ayah's highlight rectangles (what the app draws) are compared with
 *      that ink: coverage of its own words, intrusion into a neighbour's, and
 *      overlap with any medallion.
 *
 * Usage:
 *   node scripts/verify-ayah-independent.mjs                # all 604 pages
 *   node scripts/verify-ayah-independent.mjs --pages 1-30
 *   node scripts/verify-ayah-independent.mjs --verbose
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadAlpha, analyzePage, PAGE_W, PAGE_H, INK } from "./lib/mushaf-lines.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pagesDir = path.join(root, "public/quran/pages");
const mapPath = path.join(root, "public/quran/ayah-map.json");
const metaPath = path.join(root, "public/quran/ayah-meta.json");

const argv = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : dflt;
};
const verbose = argv.includes("--verbose");
const jsonOut = arg("--json", null);

/* ---------- pagination truth ---------- */
const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
const quran = JSON.parse(fs.readFileSync(path.join(root, "public/quran/quran.json"), "utf8"));
/** Global ayah index (1..6236) -> "s:a", and -> page. */
const order = [];
for (const ch of quran.chapters) {
  for (const v of ch.verses) order.push({ s: ch.id, a: v.number, page: meta.pageByAyah[order.length] });
}
const ayahsOnPage = new Map();
for (const o of order) {
  if (!ayahsOnPage.has(o.page)) ayahsOnPage.set(o.page, []);
  ayahsOnPage.get(o.page).push(o);
}

const map = JSON.parse(fs.readFileSync(arg("--map", mapPath), "utf8")).pages ?? {};

const CONTENT_X0 = 40;
const CONTENT_X1 = PAGE_W - 41;
const COVER_MIN = 0.995;      // of the ayah's own ink must sit under its band
const INTRUDE_MAX = 0.004;    // of its own ink area may be a neighbour's ink
const MED_OVERLAP_MAX = 6;    // px of a band allowed to touch a medallion box

const failures = [];
const pageIssues = [];
let checked = 0;
const stats = { fullWidthRects: 0, noRect: 0, underCover: 0, intrude: 0, medOverlap: 0, continuation: 0 };

function fail(rec) {
  failures.push(rec);
}


/**
 * A medallion is the ringed ayah number: a small ring (90-115 px wide on the
 * 1280 px raster) whose hole holds the number's strokes. The page's ornamental
 * frame offers rings too, but its holes are filled with dense foliage, so the
 * ink share inside the hole separates them cleanly: numbers stay under about
 * a fifth, frame ornaments sit near a half.
 */
function isMedallion(a, m) {
  const w = m.x1 - m.x0 + 1;
  const h = m.y1 - m.y0 + 1;
  if (w < 60 || w > 150) return false;
  if (h < 50 || h > 150) return false;
  const ix0 = m.x0 + Math.round(w * 0.28);
  const ix1 = m.x1 - Math.round(w * 0.28);
  const iy0 = m.y0 + Math.round(h * 0.28);
  const iy1 = m.y1 - Math.round(h * 0.28);
  let ink = 0;
  let tot = 0;
  for (let y = iy0; y <= iy1; y += 1) {
    for (let x = ix0; x <= ix1; x += 1) {
      tot += 1;
      if (a[y * PAGE_W + x] > INK) ink += 1;
    }
  }
  return tot > 0 && ink / tot <= 0.37;
}


/**
 * The printed text block's vertical extent. A surah-opening page draws a ruled
 * frame across the top and bottom of the paper; those rules are dense rows, so
 * the block starts under the last of them and ends above the first of them.
 */
function textBlock(a) {
  const rowInk = (y) => {
    let n = 0;
    for (let x = 0; x < PAGE_W; x += 1) if (a[y * PAGE_W + x] > INK) n += 1;
    return n / PAGE_W;
  };
  let y0 = 0;
  for (let y = 0; y < 260; y += 1) if (rowInk(y) > 0.7) y0 = y + 1;
  let y1 = PAGE_H;
  for (let y = PAGE_H - 1; y > 1780; y -= 1) if (rowInk(y) > 0.7) y1 = y;
  return { y0, y1 };
}

/**
 * Page furniture: the ruled frame and the surah-name pill are printed, but
 * they are not the words of an ayah, so they must not be counted as an ayah's
 * ink. Both are long straight strokes, which no Arabic word produces, and a
 * pill is a pair of them a short distance apart: the box between the pair is
 * masked too.
 */
function furnitureMask(a) {
  const m = new Uint8Array(PAGE_W * PAGE_H);
  const rules = [];
  for (let y = 0; y < PAGE_H; y += 1) {
    let run = 0;
    for (let x = 0; x < PAGE_W; x += 1) {
      if (a[y * PAGE_W + x] > INK) {
        run += 1;
        if (run === 110) {
          for (let k = x - 109; k <= x; k += 1) m[y * PAGE_W + k] = 1;
        } else if (run > 110) m[y * PAGE_W + x] = 1;
      } else run = 0;
    }
    /* Record the long runs of this row for pill pairing. */
    let s0 = -1;
    for (let x = 0; x <= PAGE_W; x += 1) {
      const ink = x < PAGE_W && a[y * PAGE_W + x] > INK;
      if (ink && s0 < 0) s0 = x;
      if (!ink && s0 >= 0) {
        if (x - s0 >= 200) rules.push({ y, x0: s0, x1: x - 1 });
        s0 = -1;
      }
    }
  }
  for (let x = 0; x < PAGE_W; x += 1) {
    let run = 0;
    for (let y = 0; y < PAGE_H; y += 1) {
      if (a[y * PAGE_W + x] > INK) {
        run += 1;
        if (run === 50) for (let k = y - 49; k <= y; k += 1) m[k * PAGE_W + x] = 1;
        else if (run > 50) m[y * PAGE_W + x] = 1;
      } else run = 0;
    }
  }
  /* Pill: two parallel rules close together, overlapping in x. */
  for (let i = 0; i < rules.length; i += 1) {
    for (let j = i + 1; j < rules.length; j += 1) {
      const A = rules[i];
      const B = rules[j];
      const dy = B.y - A.y;
      if (dy < 20) continue;
      if (dy > 130) break;
      const ox = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0);
      if (ox < 150) continue;
      for (let y = A.y; y <= B.y; y += 1) for (let x = Math.max(A.x0, B.x0); x <= Math.min(A.x1, B.x1); x += 1) m[y * PAGE_W + x] = 1;
    }
  }
  return m;
}

async function verifyPage(p) {
  const a = await loadAlpha(pagesDir, p);
  const bands = analyzePage(a);
  const orig = Uint8Array.from(a);
  const block = textBlock(orig);
  const furn = furnitureMask(a);
  /* Everything outside the printed text block is the page's ornament: not an
     ayah's ink, so it must not be counted as one. */
  for (let y = 0; y < PAGE_H; y += 1) {
    const row = y * PAGE_W;
    if (y < block.y0 || y >= block.y1) { a.fill(0, row, row + PAGE_W); continue; }
    for (let x = 0; x < PAGE_W; x += 1) if (furn[row + x]) a[row + x] = 0;
  }
  const expected = ayahsOnPage.get(p) ?? [];

  /* Medallions in reading order: band by band, right to left. */
  const meds = [];
  bands.forEach((b, bi) => {
    const ms = [...b.meds].sort((m, n) => n.x0 - m.x0);
    for (const m of ms) {
      if (m.y0 < block.y0 || m.y1 >= block.y1) continue; // page ornament, not a medallion
      if (isMedallion(orig, m)) meds.push({ ...m, band: bi });
    }
  });

  const entries = map[String(p)] ?? [];
  const byKey = new Map(entries.map((e) => [`${e.s}:${e.a}`, e]));

  /* Page-level anomaly: the page's printed medallions must be exactly its
     ayahs, in order. */
  const printed = meds.length;
  if (printed !== expected.length) {
    pageIssues.push({
      page: p,
      printedMedallions: printed,
      ayahsOnPage: expected.length,
      note: "medallion count does not match the page's ayah count",
    });
  }

  /* Label every ink pixel with an ayah index (index into `expected`, -1 = not
     an ayah of this page: page furniture, or the tail of an ayah that started
     on an earlier page but whose medallion is on that earlier page). */
  const label = new Int16Array(PAGE_W * PAGE_H).fill(-2); // -2 = blank/paper
  const medMask = new Uint8Array(PAGE_W * PAGE_H);
  for (const m of meds) {
    const [y0, y1] = bands[m.band].band;
    for (let y = y0; y < y1; y += 1) for (let x = m.x0; x <= m.x1; x += 1) medMask[y * PAGE_W + x] = 1;
  }

  /* Reading order over the whole page, computed once per printed line.
     `carry` is the ayah whose text runs into this line from the one above;
     it starts at -1 because the top of a page can carry the tail of an ayah
     whose medallion was printed on the previous page. */
  /* The first medallion on a page ends the page's first ayah, so the text to
     its right is ayah 0: a page break never moves the numbering, it only
     moves the paper. */
  let carry = 0;
  const bandLabel = new Int16Array(PAGE_W);
  bands.forEach((b, bi) => {
    const [y0, y1] = b.band;
    const rowMeds = meds.filter((m) => m.band === bi); // already right-to-left
    bandLabel.fill(-1);
    let cur = carry;
    let mi = 0;
    for (let x = CONTENT_X1; x >= CONTENT_X0; x -= 1) {
      let m = rowMeds[mi];
      while (m && x < m.x0) {
        /* The scan has just passed this medallion: its ayah ends here. */
        cur = meds.indexOf(m) + 1;
        mi += 1;
        m = rowMeds[mi];
      }
      if (m && x >= m.x0 && x <= m.x1) continue; // medallion stroke
      bandLabel[x] = cur >= 0 && cur < expected.length ? cur : -1;
    }
    if (rowMeds.length) carry = meds.indexOf(rowMeds[rowMeds.length - 1]) + 1;
    for (let y = y0; y < y1; y += 1) {
      const row = y * PAGE_W;
      for (let x = CONTENT_X0; x <= CONTENT_X1; x += 1) {
        const i = row + x;
        if (a[i] <= INK) continue;
        if (medMask[i]) { label[i] = -1; continue; }
        label[i] = bandLabel[x];
      }
    }
  });

  /* Per-ayah ink: bounding box, area, and the pixels themselves. */
  const ink = expected.map(() => ({ n: 0, x0: PAGE_W, x1: -1, y0: PAGE_H, y1: -1, px: [] }));
  for (let i = 0; i < label.length; i += 1) {
    const l = label[i];
    if (l < 0) continue;
    const x = i % PAGE_W;
    const y = (i - x) / PAGE_W;
    const t = ink[l];
    t.n += 1;
    t.px.push(i);
    if (x < t.x0) t.x0 = x;
    if (x > t.x1) t.x1 = x;
    if (y < t.y0) t.y0 = y;
    if (y > t.y1) t.y1 = y;
  }

  /* Rects the app would draw, in page pixels. */
  const rectsOf = (e) =>
    (e?.hl ?? e?.t ?? e?.h ?? e?.r ?? []).map((r) => [
      Math.round(r[0] * PAGE_W),
      Math.round(r[1] * PAGE_H),
      Math.round(r[2] * PAGE_W),
      Math.round(r[3] * PAGE_H),
    ]);

  for (let k = 0; k < expected.length; k += 1) {
    const { s, a: ay } = expected[k];
    const key = `${s}:${ay}`;
    const t = ink[k];
    checked += 1;
    if (!t || t.n === 0) continue; // ayah has no ink on this page (should not happen)

    const e = byKey.get(key);
    const rects = rectsOf(e);
    const tag = { page: p, ayah: key };

    if (!rects.length) {
      stats.noRect += 1;
      fail({ ...tag, kind: "no-band", detail: `no highlight on page ${p} though ${t.n} ink px are printed for it` });
      continue;
    }

    /* Coverage of its own ink. */
    const covered = new Uint8Array(t.n);
    const ownSet = new Set(t.px);
    let coveredN = 0;
    let intrudeN = 0;
    let medHit = 0;
    for (const [rx0, ry0, rx1, ry1] of rects) {
      if (rx1 - rx0 >= (CONTENT_X1 - CONTENT_X0) * 0.92) stats.fullWidthRects += 1;
      for (let y = Math.max(0, ry0); y < Math.min(PAGE_H, ry1); y += 1) {
        for (let x = Math.max(0, rx0); x < Math.min(PAGE_W, rx1); x += 1) {
          const i = y * PAGE_W + x;
          if (medMask[i]) { medHit += 1; continue; }
          if (a[i] <= INK) continue;
          const l = label[i];
          if (l === k) continue;
          /* Ink under the band that is not this ayah's own. */
          if (l >= 0 || l === -1) intrudeN += 1;
        }
      }
    }
    for (let j = 0; j < t.px.length; j += 1) {
      const i = t.px[j];
      const x = i % PAGE_W;
      const y = (i - x) / PAGE_W;
      for (const [rx0, ry0, rx1, ry1] of rects) {
        if (x >= rx0 && x < rx1 && y >= ry0 && y < ry1) { covered[j] = 1; break; }
      }
    }
    for (let j = 0; j < t.n; j += 1) if (covered[j]) coveredN += 1;
    const cov = coveredN / t.n;
    const intr = intrudeN / t.n;

    if (cov < COVER_MIN) {
      stats.underCover += 1;
      fail({
        ...tag,
        kind: "coverage",
        detail: `only ${(cov * 100).toFixed(1)}% of its ${t.n} ink px sit under the band (${t.n - coveredN} px bare)`,
        inkBox: [t.x0, t.y0, t.x1, t.y1],
        rects: rects.map((r) => r.join(",")),
      });
    }
    if (intr > INTRUDE_MAX) {
      stats.intrude += 1;
      fail({
        ...tag,
        kind: "intrusion",
        detail: `band covers ${intrudeN} ink px (${(intr * 100).toFixed(1)}% of the ayah) that belong to another ayah or to page furniture`,
        inkBox: [t.x0, t.y0, t.x1, t.y1],
        rects: rects.map((r) => r.join(",")),
      });
    }
    if (medHit > MED_OVERLAP_MAX) {
      stats.medOverlap += 1;
      fail({
        ...tag,
        kind: "medallion",
        detail: `band covers ${medHit} px of an ayah-number medallion`,
        rects: rects.map((r) => r.join(",")),
      });
    }
  }
}

/* ---------- run ---------- */
const range = arg("--pages", null);
let pages = [];
if (range) {
  for (const part of range.split(",")) {
    const [lo, hi] = part.split("-").map(Number);
    for (let p = lo; p <= (hi || lo); p += 1) pages.push(p);
  }
} else {
  pages = Array.from({ length: 604 }, (_, i) => i + 1);
}

const t0 = Date.now();
for (const p of pages) {
  await verifyPage(p);
  if (verbose) process.stdout.write(`page ${p}: ${failures.length} failure(s) so far\n`);
}

const out = {
  pages: pages.length,
  ayahsChecked: checked,
  ayahsFailing: new Set(failures.map((f) => `${f.page}/${f.ayah}`)).size,
  failures: failures.length,
  stats,
  pageIssues,
  first: failures.slice(0, 60),
  ms: Date.now() - t0,
};
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ ...out, all: failures }, null, 1));

console.log(`pages checked: ${out.pages}`);
console.log(`ayahs checked: ${out.ayahsChecked}`);
console.log(`ayahs failing: ${out.ayahsFailing}`);
console.log(`findings: ${out.failures}`);
console.log(`  no band:      ${stats.noRect}`);
console.log(`  under-covered: ${stats.underCover}`);
console.log(`  intruding:    ${stats.intrude}`);
console.log(`  medallion hit: ${stats.medOverlap}`);
console.log(`  full-line-width bands (informational): ${stats.fullWidthRects}`);
console.log(`pages with medallion/ayah count mismatch: ${pageIssues.length}`);
for (const pi of pageIssues.slice(0, 20)) console.log(`  page ${pi.page}: printed ${pi.printedMedallions}, ayahs ${pi.ayahsOnPage}`);
if (failures.length) {
  console.log("\nfirst failures:");
  for (const f of failures.slice(0, 30)) console.log(`  p${f.page} ${f.ayah} [${f.kind}] ${f.detail}`);
}
console.log(`\n${out.ms} ms`);
