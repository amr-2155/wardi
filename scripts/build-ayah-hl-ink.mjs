/**
 * Rebuilds the ayah highlight (`hl`) from the printed page itself.
 *
 * The previous geometry came from the tap boxes: it decided which printed words
 * belong to which ayah by asking where a finger would land, so a box that
 * drifted a line handed an ayah the wrong words, or gave it one line of a
 * three-line ayah. This builder never looks at the tap boxes for the highlight.
 *
 * For every page it finds the ayah-number medallions in the raster, walks the
 * page in reading order (line by line, right to left) and switches ayah each
 * time it passes a medallion. Every printed column of the line then knows its
 * ayah, and each ayah's highlight is the span of its own columns on each line
 * it is printed on — so a three-line ayah gets three bands, and a band never
 * reaches past the medallion into the next ayah.
 *
 * The tap boxes (`r`, `h`, `t`) are left exactly as they were: only `hl` is
 * replaced. An ayah that runs over a page break also gets an entry on the page
 * it runs onto, so its top part is drawn there too.
 *
 *   node scripts/build-ayah-hl-ink.mjs [--pages 1-604] [--out FILE] [--dry]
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
const arg = (n, d) => {
  const i = argv.indexOf(n);
  return i >= 0 ? argv[i + 1] : d;
};
const dry = argv.includes("--dry");
const outPath = arg("--out", mapPath);

const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
const quran = JSON.parse(fs.readFileSync(path.join(root, "public/quran/quran.json"), "utf8"));
const order = [];
for (const ch of quran.chapters) {
  for (const v of ch.verses) order.push({ s: ch.id, a: v.number, page: meta.pageByAyah[order.length] });
}
const ayahsOnPage = new Map();
for (const o of order) {
  if (!ayahsOnPage.has(o.page)) ayahsOnPage.set(o.page, []);
  ayahsOnPage.get(o.page).push(o);
}
const map = JSON.parse(fs.readFileSync(mapPath, "utf8")).pages;

const X0 = 40;
const X1 = PAGE_W - 41;
const PAD = 4;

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

function furnitureMask(a, block) {
  const m = new Uint8Array(PAGE_W * PAGE_H);
  const rules = [];
  for (let y = block.y0; y < block.y1; y += 1) {
    let run = 0;
    for (let x = 0; x < PAGE_W; x += 1) {
      if (a[y * PAGE_W + x] > INK) {
        run += 1;
        if (run === 110) for (let k = x - 109; k <= x; k += 1) m[y * PAGE_W + k] = 1;
        else if (run > 110) m[y * PAGE_W + x] = 1;
      } else run = 0;
    }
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
    for (let y = block.y0; y < block.y1; y += 1) {
      if (a[y * PAGE_W + x] > INK) {
        run += 1;
        if (run === 50) for (let k = y - 49; k <= y; k += 1) m[k * PAGE_W + x] = 1;
        else if (run > 50) m[y * PAGE_W + x] = 1;
      } else run = 0;
    }
  }
  for (let i = 0; i < rules.length; i += 1) {
    for (let j = i + 1; j < rules.length; j += 1) {
      const A = rules[i];
      const B = rules[j];
      const dy = B.y - A.y;
      if (dy < 20) continue;
      if (dy > 130) break;
      if (Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0) < 150) continue;
      for (let y = A.y; y <= B.y; y += 1)
        for (let x = Math.max(A.x0, B.x0); x <= Math.min(A.x1, B.x1); x += 1) m[y * PAGE_W + x] = 1;
    }
  }
  return m;
}

function isMedallion(orig, m) {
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
      if (orig[y * PAGE_W + x] > INK) ink += 1;
    }
  }
  return tot > 0 && ink / tot <= 0.37;
}

/** Everything the builder and the verifier agree on about one page. */
export async function analyze(p) {
  const raw = await loadAlpha(pagesDir, p);
  const orig = Uint8Array.from(raw);
  const block = textBlock(orig);
  const bands = analyzePage(orig);
  const furn = furnitureMask(orig, block);
  const a = Uint8Array.from(orig);
  for (let y = 0; y < PAGE_H; y += 1) {
    const row = y * PAGE_W;
    if (y < block.y0 || y >= block.y1) {
      a.fill(0, row, row + PAGE_W);
      continue;
    }
    for (let x = 0; x < PAGE_W; x += 1) if (furn[row + x]) a[row + x] = 0;
  }
  const meds = [];
  bands.forEach((b, bi) => {
    for (const m of [...b.meds].sort((m, n) => n.x0 - m.x0)) {
      if (m.y0 < block.y0 || m.y1 >= block.y1) continue;
      if (isMedallion(orig, m)) meds.push({ ...m, band: bi });
    }
  });
  return { a, orig, bands, meds, block };
}

const report = { pages: 0, rewritten: 0, skipped: [], continuations: 0, rects: 0 };
/** Only the pages this run rewrote, plus the ones it left untouched on purpose. */
const outPages = {};

async function buildPage(p) {
  const expected = ayahsOnPage.get(p) ?? [];
  const { a, bands, meds } = await analyze(p);
  if (meds.length !== expected.length) {
    report.skipped.push({ page: p, printed: meds.length, ayahs: expected.length });
    /* Its geometry stays as it was: a page whose medallions did not all come
       out of the raster cannot be rebuilt safely. */
    if (map[String(p)]) outPages[String(p)] = map[String(p)];
    return null;
  }
  const medMask = new Uint8Array(PAGE_W * PAGE_H);
  for (const m of meds) {
    const [y0, y1] = bands[m.band].band;
    for (let y = y0; y < y1; y += 1) for (let x = m.x0; x <= m.x1; x += 1) medMask[y * PAGE_W + x] = 1;
  }
  /* Line ink top/bottom, medallions aside: every band on one line shares the
     same height, which is what keeps the highlight the same weight. */
  const lineY = bands.map((b) => {
    const [y0, y1] = b.band;
    let t = y1;
    let bo = y0;
    for (let y = y0; y < y1; y += 1) {
      for (let x = X0; x <= X1; x += 1) {
        if (a[y * PAGE_W + x] > INK && !medMask[y * PAGE_W + x]) {
          if (y < t) t = y;
          if (y > bo) bo = y;
          break;
        }
      }
    }
    return { top: t, bottom: bo, valid: bo >= t };
  });

  /* Reading order, band by band. Label -1 = ink that is not one of this page's
     ayahs: page furniture, or the tail of the ayah that started on the page
     before. `cont` collects that tail so it can be highlighted here too. */
  const parts = expected.map(() => []);
  const cont = [];
  let carry = 0;
  bands.forEach((b, bi) => {
    const [y0, y1] = b.band;
    const rowMeds = meds.filter((m) => m.band === bi);
    let cur = carry;
    let mi = 0;
    const lab = new Int16Array(PAGE_W).fill(-1);
    for (let x = X1; x >= X0; x -= 1) {
      let m = rowMeds[mi];
      while (m && x < m.x0) {
        cur = meds.indexOf(m) + 1;
        mi += 1;
        m = rowMeds[mi];
      }
      if (m && x >= m.x0 && x <= m.x1) continue;
      lab[x] = cur >= 0 && cur < expected.length ? cur : -1;
    }
    if (rowMeds.length) carry = meds.indexOf(rowMeds[rowMeds.length - 1]) + 1;
    /* Span of each ayah's printed columns on this line. */
    const spans = new Map();
    let contSpan = null;
    for (let x = X0; x <= X1; x += 1) {
      let hasInk = false;
      for (let y = y0; y < y1; y += 1) {
        if (a[y * PAGE_W + x] > INK && !medMask[y * PAGE_W + x]) { hasInk = true; break; }
      }
      if (!hasInk) continue;
      if (lab[x] < 0) {
        contSpan = contSpan ?? { x0: x, x1: x };
        contSpan.x0 = Math.min(contSpan.x0, x);
        contSpan.x1 = Math.max(contSpan.x1, x);
        continue;
      }
      const s = spans.get(lab[x]) ?? { x0: x, x1: x };
      s.x0 = Math.min(s.x0, x);
      s.x1 = Math.max(s.x1, x);
      spans.set(lab[x], s);
    }
    for (const [k, s] of spans) parts[k].push({ bi, ...s });
    if (contSpan) cont.push({ bi, ...contSpan });
  });

  /* The padding never reaches into an ayah-number medallion: the band stops
     at the ornament's own edge, so a ring that touches its word cannot be
     covered and a neighbour's ornament is never painted over. */
  const toRect = (part) => {
    const ly = lineY[part.bi];
    let x0 = part.x0 - PAD;
    let x1 = part.x1 + PAD;
    for (const m of meds) {
      if (m.band !== part.bi) continue;
      if (m.x0 > part.x1 && m.x0 - 1 < x1) x1 = m.x0 - 1;
      if (m.x1 < part.x0 && m.x1 + 1 > x0) x0 = m.x1 + 1;
    }
    x0 = Math.max(X0, x0);
    x1 = Math.min(X1, x1);
    /* x1 and the bottom row are inclusive in the raster, exclusive in the
       drawn band: the app spans (r[2]-r[0]) pixels, so the last printed column
       has to be one past the last printed pixel. */
    return [x0 / PAGE_W, ly.top / PAGE_H, (x1 + 1) / PAGE_W, (ly.bottom + 1) / PAGE_H].map(
      (v) => Math.round(v * 10000) / 10000,
    );
  };

  const list = map[String(p)] ?? [];
  const byKey = new Map(list.map((e) => [`${e.s}:${e.a}`, e]));
  for (let k = 0; k < expected.length; k += 1) {
    const key = `${expected[k].s}:${expected[k].a}`;
    const rects = parts[k].filter((q) => lineY[q.bi].valid).map(toRect);
    if (!rects.length) continue;
    const e = byKey.get(key);
    if (e) e.hl = rects;
    else {
      const entry = { s: expected[k].s, a: expected[k].a, r: [rects[0]], hl: rects };
      list.push(entry);
      byKey.set(key, entry);
    }
    report.rects += rects.length;
  }

  /* The ayah that runs onto this page from the one before: its top part is
     printed here, so it is highlighted here too. Its tap target is the first
     printed part only, which never overlaps another ayah's words. */
  if (cont.length) {
    const prevAyah = order[order.findIndex((o) => o.page === p) - 1];
    if (prevAyah) {
      const key = `${prevAyah.s}:${prevAyah.a}`;
      const rects = cont.filter((q) => lineY[q.bi].valid).map(toRect);
      const e = byKey.get(key);
      if (e) {
        /* An entry already on this page for the same ayah keeps its own parts;
           the continuation adds the top ones. */
        e.hl = [...new Set([...rects, ...(e.hl ?? [])].map((r) => r.join(",")))].map((s) => s.split(",").map(Number));
      } else {
        list.unshift({ s: prevAyah.s, a: prevAyah.a, r: [rects[0]], hl: rects });
      }
      report.continuations += 1;
    }
  }
  map[String(p)] = list;
  outPages[String(p)] = list;
  report.rewritten += 1;
  return true;
}

let pages = [];
const range = arg("--pages", null);
if (range) {
  for (const part of range.split(",")) {
    const [lo, hi] = part.split("-").map(Number);
    for (let p = lo; p <= (hi || lo); p += 1) pages.push(p);
  }
} else pages = Array.from({ length: 604 }, (_, i) => i + 1);

const t0 = Date.now();
for (const p of pages) await buildPage(p);
report.pages = pages.length;

if (!dry) fs.writeFileSync(outPath, JSON.stringify({ pages: outPages }));

console.log(`pages: ${report.pages}`);
console.log(`rewritten: ${report.rewritten}`);
console.log(`highlight rects: ${report.rects}`);
console.log(`continuation parts: ${report.continuations}`);
console.log(`skipped (medallion count != ayah count): ${report.skipped.length}`);
for (const s of report.skipped.slice(0, 20)) console.log(`  page ${s.page}: printed ${s.printed}, ayahs ${s.ayahs}`);
console.log(`${Date.now() - t0} ms${dry ? " (dry run)" : ` -> ${outPath}`}`);
