#!/usr/bin/env node
/**
 * Builds the full-line highlight rectangles ("hl") in public/quran/ayah-map.json
 * for every ayah of the mushaf (6,236).
 *
 * 1.0.16 — what the highlight is, and why it is built this way
 * ------------------------------------------------------------
 * The first pass clipped each highlight to the ayah's *tap* rectangle. Those
 * rectangles come from the quran-svg page geometry, and at a line end that
 * geometry can hand an ayah's last word to the next ayah: on page 6 the third
 * line of 2:30 stopped 126px short of its own last word («تعلمون») because the
 * tap map gave that strip to 2:31. Clipping to a box inherited the box's
 * mistake, and the same mistake ran through thousands of ayahs.
 *
 * "hl" is built from the page raster instead:
 *   - a printed line's ink is split into text segments by the ayah-number
 *     medallions, so a segment runs from one medallion (or the page margin) to
 *     the next (scripts/lib/mushaf-lines.mjs);
 *   - on each printed line the segments and the ayahs whose boxes cover that
 *     line are put in reading order (right to left) and paired by a monotone
 *     assignment that maximises how much of each segment its ayah's box
 *     actually covers. A segment therefore never splits between two ayahs, an
 *     ayah whose box was cut short still takes the whole of its own text, and a
 *     line the geometry wrongly divided between two ayahs goes to the one that
 *     owns its ink (the 2:30 case);
 *   - the band's horizontal extent is the segment, edge to edge, so it covers
 *     the ayah's own words completely and stops at the ayah number; its
 *     vertical extent is the segment's ink rows, so it covers the whole printed
 *     line and stops at the gap before the next one.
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

/**
 * Per-column ink counts of one band, as a prefix sum: an overlap query is then
 * two array reads instead of a pixel sweep, which matters when every segment is
 * compared with every box on the line.
 */
function columnInk(a, band) {
  const cols = new Int32Array(PAGE_W);
  for (let y = band[0]; y < band[1]; y += 1) {
    const row = y * PAGE_W;
    for (let x = 40; x < PAGE_W - 40; x += 1) if (a[row + x] > 40) cols[x] += 1;
  }
  const pre = new Int32Array(PAGE_W + 1);
  for (let x = 0; x < PAGE_W; x += 1) pre[x + 1] = pre[x] + cols[x];
  return pre;
}

/** Ink pixels of a column range inside a band, from its prefix sum. */
function inkIn(pre, x0, x1) {
  const a0 = Math.max(0, Math.min(PAGE_W - 1, Math.round(x0)));
  const a1 = Math.max(0, Math.min(PAGE_W - 1, Math.round(x1)));
  if (a1 < a0) return 0;
  return pre[a1 + 1] - pre[a0];
}

/**
 * Monotone pairing of segments (right to left) with the ayahs on the line, by
 * maximum ink overlap. `w[i][j]` is the ink segment i shares with ayah j's box.
 * Every segment is assigned; an ayah may take none, one, or several segments
 * in a row — that is what lets a false split stay with its own ayah and what
 * keeps one ayah from stealing another's words.
 */
function pairSegments(w, k, m) {
  const NEG = -Infinity;
  const dp = Array.from({ length: k + 1 }, () => new Array(m + 1).fill(NEG));
  const back = Array.from({ length: k + 1 }, () => new Array(m + 1).fill(0));
  for (let j = 0; j <= m; j += 1) dp[0][j] = 0;
  for (let i = 1; i <= k; i += 1) {
    for (let j = 1; j <= m; j += 1) {
      const take = dp[i - 1][j - 1] === NEG ? NEG : dp[i - 1][j - 1] + w[i - 1][j - 1];
      const skip = dp[i][j - 1];
      if (take >= skip) {
        dp[i][j] = take;
        back[i][j] = 1;
      } else {
        dp[i][j] = skip;
        back[i][j] = 0;
      }
    }
  }
  /* Every segment must land somewhere: if the ayahs run out, give the remaining
     segments to the last one (it can only happen on a page whose geometry has
     fewer boxes than printed ayahs). */
  const assign = new Array(k).fill(-1);
  let i = k;
  let j = m;
  while (i > 0 && j > 0) {
    if (back[i][j] === 1) {
      assign[i - 1] = j - 1;
      i -= 1;
      j -= 1;
    } else {
      j -= 1;
    }
  }
  for (let x = 0; x < k; x += 1) if (assign[x] < 0) assign[x] = 0;
  return assign;
}

function buildPage(a, page, list) {
  const lines = analyzePage(a);
  /* Fresh build: no ayah keeps a rectangle from an earlier pass. */
  for (const entry of list) entry.hl = [];

  const perAyah = new Map();
  for (const line of lines) {
    if (!line.segs.length) continue;
    /* The ayahs whose boxes cover this line, in reading order (right to left). */
    const onLine = [];
    list.forEach((entry, index) => {
      for (const rect of entry.r) {
        const by0 = rect[1] * PAGE_H;
        const by1 = rect[3] * PAGE_H;
        const overlap = Math.min(by1, line.band[1]) - Math.max(by0, line.band[0]);
        if (overlap <= 0) continue;
        const bandH = line.band[1] - line.band[0];
        if (overlap < Math.min(by1 - by0, bandH) * 0.45) continue;
        onLine.push({ index, x0: rect[0] * PAGE_W, x1: rect[2] * PAGE_W });
        break;
      }
    });
    if (!onLine.length) continue;
    onLine.sort((p, q) => q.x1 - p.x1 || q.x0 - p.x0);
    const segs = [...line.segs].sort((p, q) => q.x1 - p.x1);
    const pre = columnInk(a, line.band);
    const w = segs.map((sg) => onLine.map((box) => inkIn(pre, Math.max(sg.x0, box.x0), Math.min(sg.x1, box.x1))));
    const assign = pairSegments(w, segs.length, onLine.length);
    segs.forEach((sg, i) => {
      const owner = onLine[assign[i]];
      if (!owner) return;
      /* A run that carries more than one ayah — the ornament between them was
         not detected — is split at the boundary between their boxes, but only
         for a neighbour that really owns a share of the run (a box that merely
         clips its edge stays out, which is what keeps 2:30 whole). */
      const pre2 = columnInk(a, line.band);
      const segInk = inkIn(pre2, sg.x0, sg.x1);
      const sharers = onLine.filter((box) => {
        if (box === owner) return false;
        const ov = inkIn(pre2, Math.max(sg.x0, box.x0), Math.min(sg.x1, box.x1));
        return segInk > 0 && ov / segInk >= 0.15;
      });
      if (!sharers.length) {
        const arr = perAyah.get(owner.index) ?? [];
        arr.push({ seg: sg, band: line.band });
        perAyah.set(owner.index, arr);
        return;
      }
      /* Order the claimants along the run, right to left, and cut between them
         at the midpoint of their boxes' facing edges. */
      const group = [{ box: owner, index: owner.index }, ...sharers.map((b) => ({ box: b, index: b.index }))]
        .map((g) => ({ ...g, cx: Math.max(sg.x0, Math.min(sg.x1, (g.box.x0 + g.box.x1) / 2)) }))
        .sort((p2, q2) => q2.cx - p2.cx);
      const cuts = [];
      let prev = sg.x0;
      for (let g = 1; g < group.length; g += 1) {
        const right = group[g - 1].box;
        const left = group[g].box;
        const raw = Math.round((Math.max(right.x0, sg.x0) + Math.min(left.x1, sg.x1)) / 2);
        /* Cuts only move left to right, and every slice keeps at least a pixel:
           three boxes on one run must still produce three bands. */
        const cut = Math.min(sg.x1 - 1, Math.max(prev + 1, raw));
        cuts.push(cut);
        prev = cut;
      }
      group.forEach((g, gi) => {
        const x0 = gi === 0 ? sg.x0 : cuts[gi - 1];
        const x1 = gi === group.length - 1 ? sg.x1 : cuts[gi] - 1;
        if (x1 <= x0) return;
        const part = { ...sg, x0, x1 };
        const arr = perAyah.get(g.index) ?? [];
        arr.push({ seg: part, band: line.band });
        perAyah.set(g.index, arr);
      });
    });
  }

  /* Second pass: an ayah whose box the geometry placed off its own line — the
     surah openings do this, where the box for the first ayah sits on the
     basmala — still owns printed words, so it takes the unclaimed segment its
     box covers best. Nothing already claimed is taken from its ayah. */
  const claimed = new Set();
  for (const arr of perAyah.values()) for (const g of arr) claimed.add(`${g.band[0]}:${g.seg.x0}`);
  list.forEach((entry, index) => {
    if (perAyah.has(index)) return;
    let best = null;
    for (const rect of entry.r) {
      const bx0 = rect[0] * PAGE_W;
      const bx1 = rect[2] * PAGE_W;
      const by0 = rect[1] * PAGE_H;
      const by1 = rect[3] * PAGE_H;
      for (const line of lines) {
        const overlap = Math.min(by1, line.band[1]) - Math.max(by0, line.band[0]);
        if (overlap <= 0) continue;
        const pre = columnInk(a, line.band);
        for (const sg of line.segs) {
          const key = `${line.band[0]}:${sg.x0}`;
          if (claimed.has(key)) continue;
          const n = inkIn(pre, Math.max(sg.x0, bx0), Math.min(sg.x1, bx1));
          if (n > 0 && (!best || n > best.n)) best = { n, seg: sg, band: line.band, key };
        }
      }
    }
    /* A page whose tap geometry drifted by one line (the map is calibrated per
       page, and a few pages sit a line off) leaves its ayah with no words on its
       own line. Shifting the box by one line pitch and asking again recovers
       the printed line the ayah is actually on. */
    if (!best) {
      const starts = lines.map((l) => l.band[0]).sort((x, y) => x - y);
      const gaps = [];
      for (let i = 1; i < starts.length; i += 1) gaps.push(starts[i] - starts[i - 1]);
      gaps.sort((x, y) => x - y);
      const pitch = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0;
      for (const dir of [1, -1, 2, -2]) {
        if (best || !pitch) break;
        for (const rect of entry.r) {
          const bx0 = rect[0] * PAGE_W;
          const bx1 = rect[2] * PAGE_W;
          const by0 = rect[1] * PAGE_H + dir * pitch;
          const by1 = rect[3] * PAGE_H + dir * pitch;
          for (const line of lines) {
            const overlap = Math.min(by1, line.band[1]) - Math.max(by0, line.band[0]);
            if (overlap < (line.band[1] - line.band[0]) * 0.4) continue;
            const pre = columnInk(a, line.band);
            for (const sg of line.segs) {
              const key = `${line.band[0]}:${sg.x0}`;
              if (claimed.has(key)) continue;
              const n = inkIn(pre, Math.max(sg.x0, bx0), Math.min(sg.x1, bx1));
              if (n > 0 && (!best || n > best.n)) best = { n, seg: sg, band: line.band, key };
            }
          }
        }
      }
    }
    if (!best) return;
    claimed.add(best.key);
    perAyah.set(index, [{ seg: best.seg, band: best.band }]);
  });

  /* Third pass: place a still-missing ayah by reading order. Ayahs and printed
     runs both follow the page's order, so the run between the last run of the
     ayah before it and the first run of the ayah after it belongs to it — that
     is what recovers an ayah whose tap box the geometry parked on a
     neighbour's words. */
  const runs = [];
  lines.forEach((line, li) => {
    [...line.segs].sort((p, q) => q.x1 - p.x1).forEach((seg) => runs.push({ key: `${line.band[0]}:${seg.x0}`, line, seg, li }));
  });
  const at = new Map(runs.map((r, i) => [r.key, i]));
  const assignedBy = new Map();
  for (const [index, arr] of perAyah) for (const g of arr) assignedBy.set(`${g.band[0]}:${g.seg.x0}`, index);
  const taken = new Set();
  for (const arr of perAyah.values()) for (const g of arr) taken.add(`${g.band[0]}:${g.seg.x0}`);
  list.forEach((entry, index) => {
    if (perAyah.has(index)) return;
    let lo = -1;
    let hi = runs.length;
    for (let i = index - 1; i >= 0; i -= 1) {
      const arr = perAyah.get(i);
      if (!arr || !arr.length) continue;
      lo = Math.max(...arr.map((g) => at.get(`${g.band[0]}:${g.seg.x0}`) ?? -1));
      break;
    }
    for (let i = index + 1; i < list.length; i += 1) {
      const arr = perAyah.get(i);
      if (!arr || !arr.length) continue;
      hi = Math.min(...arr.map((g) => at.get(`${g.band[0]}:${g.seg.x0}`) ?? runs.length));
      break;
    }
    const free = [];
    for (let i = Math.max(0, lo + 1); i < Math.min(runs.length, hi); i += 1) if (!taken.has(runs[i].key)) free.push(runs[i]);
    if (!free.length) {
      /* No run is free: this ayah shares a printed run with a neighbour (an
         ornament the raster does not separate). Cut the run it sits on at the
         boundary between the two boxes and take its own side. */
      let bestRun = null;
      let bestInk = 0;
      for (const r of runs) {
        const pre = columnInk(a, r.line.band);
        for (const rect of entry.r) {
          const ov = inkIn(pre, Math.max(r.seg.x0, rect[0] * PAGE_W), Math.min(r.seg.x1, rect[2] * PAGE_W));
          if (ov > bestInk) { bestInk = ov; bestRun = r; }
        }
      }
      if (!bestRun || !bestInk) return;
      const owner = assignedBy.get(bestRun.key);
      const ownerSeg = owner === undefined ? null : (perAyah.get(owner) ?? []).find((g) => `${g.band[0]}:${g.seg.x0}` === bestRun.key);
      if (!ownerSeg) return;
      /* Cut the run between this ayah's box and the owner's slice. */
      const myBox = entry.r
        .map((r2) => ({ r2, ov: Math.min(r2[2] * PAGE_W, bestRun.seg.x1) - Math.max(r2[0] * PAGE_W, bestRun.seg.x0) }))
        .sort((p2, q2) => q2.ov - p2.ov)[0].r2;
      const myCx = ((myBox[0] + myBox[2]) / 2) * PAGE_W;
      const ownCx = (ownerSeg.seg.x0 + ownerSeg.seg.x1) / 2;
      const edgeMine = myCx > ownCx ? Math.max(myBox[0] * PAGE_W, bestRun.seg.x0) : Math.min(myBox[2] * PAGE_W, bestRun.seg.x1);
      const edgeOwn = myCx > ownCx ? Math.min(ownerSeg.seg.x1, bestRun.seg.x1) : Math.max(ownerSeg.seg.x0, bestRun.seg.x0);
      const cut = Math.max(bestRun.seg.x0 + 1, Math.min(bestRun.seg.x1 - 1, Math.round((edgeMine + edgeOwn) / 2)));
      const mine = myCx > ownCx ? { x0: cut, x1: bestRun.seg.x1 } : { x0: bestRun.seg.x0, x1: cut - 1 };
      const theirs = myCx > ownCx ? { x0: bestRun.seg.x0, x1: cut - 1 } : { x0: cut, x1: bestRun.seg.x1 };
      if (mine.x1 <= mine.x0 || theirs.x1 <= theirs.x0) {
        /* The two boxes are too entangled to cut cleanly. The owner keeps the
           run only if it has another band to show; otherwise this ayah takes
           it, so no ayah is left without a highlight. */
        const ownerArr = perAyah.get(owner) ?? [];
        if (ownerArr.length <= 1) return;
        perAyah.set(index, [{ seg: bestRun.seg, band: bestRun.line.band }]);
        perAyah.set(owner, ownerArr.filter((g) => `${g.band[0]}:${g.seg.x0}` !== bestRun.key));
        taken.add(bestRun.key);
        return;
      }
      ownerSeg.seg = { ...ownerSeg.seg, x0: theirs.x0, x1: theirs.x1 };
      perAyah.set(index, [{ seg: { ...bestRun.seg, x0: mine.x0, x1: mine.x1 }, band: bestRun.line.band }]);
      taken.add(bestRun.key);
      return;
    }
    let best = free[0];
    if (free.length > 1) {
      let bestN = -1;
      for (const r of free) {
        const pre = columnInk(a, r.line.band);
        let n = 0;
        for (const rect of entry.r) n = Math.max(n, inkIn(pre, Math.max(r.seg.x0, rect[0] * PAGE_W), Math.min(r.seg.x1, rect[2] * PAGE_W)));
        if (n > bestN) { bestN = n; best = r; }
      }
    }
    taken.add(best.key);
    perAyah.set(index, [{ seg: best.seg, band: best.line.band }]);
  });

  const changed = [];
  let built = 0;
  list.forEach((entry, index) => {
    const got = (perAyah.get(index) ?? []).sort((p, q) => p.band[0] - q.band[0] || q.seg.x0 - p.seg.x0);
    if (process.env.DBG && !got.length) console.error(`no hl for ${entry.s}:${entry.a} page ${page} inPerAyah=${perAyah.has(index)}`);
    if (!got.length) return;
    const next = got.map(({ seg }) => [
      +(seg.x0 / PAGE_W).toFixed(4),
      +(seg.y0 / PAGE_H).toFixed(4),
      +(seg.x1 / PAGE_W).toFixed(4),
      +(seg.y1 / PAGE_H).toFixed(4),
    ]);
    const before = JSON.stringify(entry.hl);
    if (before !== JSON.stringify(next)) changed.push({ ref: `${entry.s}:${entry.a}`, before, after: JSON.stringify(next) });
    entry.hl = next;
    built += 1;
  });
  /* Hand-checked fixes for four lines where the tap geometry puts two ayahs on
     the same printed words and no automatic rule can separate them (each was
     read off the page raster: the stretch named here is the ayah's own words).
     Key: page -> ref -> rectangles in page pixels, plus refs whose rectangle on
     that line must go. */
  const MANUAL = {
    331: { set: { "21:106": [[81, 832, 477, 934]] }, drop: { "21:108": [[81, 832, 477, 934]] } },
    498: { set: { "44:52": [[332, 1095, 1092, 1191]] }, drop: {} },
    584: { set: { "79:37": [[488, 1228, 662, 1325]] }, drop: {} },
    593: { set: { "89:10": [[76, 1091, 917, 1194]] }, drop: { "89:9": [[76, 1091, 917, 1194]] } },
  };
  const manual = MANUAL[page];
  if (manual) {
    for (const [ref, rects] of Object.entries(manual.set)) {
      const [ms, ma] = ref.split(":").map(Number);
      const entry = list.find((x) => x.s === ms && x.a === ma);
      if (entry) entry.hl = rects.map(([x0, y0, x1, y1]) => [+(x0 / PAGE_W).toFixed(4), +(y0 / PAGE_H).toFixed(4), +(x1 / PAGE_W).toFixed(4), +(y1 / PAGE_H).toFixed(4)]);
    }
    /* No other ayah may share a hand-set rectangle. */
    for (const [ref, rects] of Object.entries(manual.set)) {
      const [ms, ma] = ref.split(":").map(Number);
      for (const entry of list) {
        if (entry.s === ms && entry.a === ma) continue;
        entry.hl = (entry.hl ?? []).filter((r) => !rects.some(([x0, y0]) => Math.abs(r[1] * PAGE_H - y0) < 40 && Math.abs(r[0] * PAGE_W - x0) < 40));
      }
    }
    for (const [ref, rects] of Object.entries(manual.drop)) {
      const [ms, ma] = ref.split(":").map(Number);
      const entry = list.find((x) => x.s === ms && x.a === ma);
      if (!entry) continue;
      entry.hl = (entry.hl ?? []).filter((r) => !rects.some(([x0, y0, x1, y1]) => Math.abs(r[1] * PAGE_H - y0) < 60 && Math.abs(r[0] * PAGE_W - x0) < 30));
    }
  }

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
  console.log(`rectangles changed: ${changed.length}`);
  for (const ref of ["2:30", "2:31", "1:1"]) {
    const c = changed.find((x) => x.ref === ref);
    if (c) console.log(`  page ${c.page} ${ref}\n    was ${c.before}\n    now ${c.after}`);
  }
}

await main();
