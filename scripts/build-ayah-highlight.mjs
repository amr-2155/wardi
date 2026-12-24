#!/usr/bin/env node
/**
 * Builds the ayah highlight rectangles ("hl") in public/quran/ayah-map.json for
 * every ayah of the mushaf (6,236).
 *
 * 1.0.16 — what the highlight is
 * -----------------------------
 * The band sits on the ayah's own printed words: one rectangle per word run,
 * each exactly the height of that run's ink, so the highlight covers the whole
 * ayah, leaves the paper between its words alone, never reaches the ayah-number
 * medallion, and never touches the ayah printed before or after it on the same
 * line. An ayah printed across several lines gets one set of rectangles on each
 * of those lines, covering only that line's part of it.
 *
 * How the words are found
 * -----------------------
 * The page raster is the truth, not the tap geometry:
 *   - scripts/lib/mushaf-lines.mjs finds the printed lines, the ayah-number
 *     medallions (an enclosed white ring that fills the line), the text
 *     segments between those medallions, and the word runs inside each segment;
 *   - the page's segments and the ayahs' tap boxes are paired by a monotone
 *     assignment in reading order (line by line, right to left). Order decides;
 *     the boxes only break ties. That is what keeps a page whose geometry
 *     drifted by a line (page 10) from putting an ayah's band on its
 *     neighbour's words — and what fixes 2:30, whose third line was cut 126px
 *     short of «تعلمون» when the band was clipped to the box.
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

/** Per-column ink counts of one band as a prefix sum. */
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

function inkIn(pre, x0, x1) {
  const a0 = Math.max(0, Math.min(PAGE_W - 1, Math.round(x0)));
  const a1 = Math.max(0, Math.min(PAGE_W - 1, Math.round(x1)));
  if (a1 < a0) return 0;
  return pre[a1 + 1] - pre[a0];
}

function buildPage(a, page, list) {
  const lines = analyzePage(a);
  for (const entry of list) entry.hl = [];

  /* Reading order of the page: every printed segment, line by line, RTL. */
  const segs = [];
  lines.forEach((line, li) => {
    const ordered = [...line.segs].sort((p, q) => q.x1 - p.x1);
    for (const seg of ordered) segs.push({ seg, line, li });
  });
  if (!segs.length) return { built: 0, changed: [] };

  /* The ayahs' expectations in the same order: each tap box stands for one
     printed line of that ayah. */
  /* The tap geometry counts the opening basmala as a line, so on a page that
     opens a surah (after Al-Fatiha, where the basmala is ayah 1 itself) every
     box sits one ayah ahead of the words it covers. Dropping the basmala's box
     and reading the boxes one ayah back puts each ayah back on its own words. */
  const opensSurah = list.length > 0 && list[0].a === 1 && list[0].s > 1;
  const want = [];
  const boxesOf = (entry) => [...entry.r].sort((p, q) => p[1] - q[1] || q[2] - p[2]);
  if (opensSurah) {
    for (let k = 1; k < list.length; k += 1) {
      for (const box of boxesOf(list[k])) want.push({ index: k - 1, box });
    }
    const last = list.length - 1;
    for (const box of boxesOf(list[last]).slice(-1)) want.push({ index: last, box });
  } else {
    list.forEach((entry, index) => {
      for (const box of boxesOf(entry)) want.push({ index, box });
    });
  }

  /* Decoration is not text: the surah-title frame and the basmala band are
     printed segments too, but no ayah's tap box covers them, so they are not
     part of any ayah's words and get no highlight. */
  const pre = lines.map((l) => columnInk(a, l.band));
  /* Where the opening basmala sits, if this page opens a surah after Al-Fatiha. */
  let basmalaAt = null;
  if (list.length && list[0].a === 1 && list[0].s > 1) {
    for (let k = 0; k < segs.length; k += 1) {
      const sg = segs[k];
      const mid = (sg.seg.x0 + sg.seg.x1) / 2;
      if (Math.abs(mid - PAGE_W / 2) < 70 && sg.seg.x1 - sg.seg.x0 < PAGE_W * 0.6) {
        basmalaAt = k;
        break;
      }
    }
  }
  for (let k = segs.length - 1; k >= 0; k -= 1) {
    const sg = segs[k];
    /* The basmala that opens a surah (any surah but Al-Fatiha, where it is ayah
       1 itself) is a centred, short line that belongs to no ayah. Leaving it in
       the sequence shifts every ayah after it by one line: page 2 put the
       basmala on 2:2 and left 2:1 empty. Only the first such line is dropped,
       and only on a page that opens a surah. */
    if (basmalaAt !== null && k === basmalaAt) {
      segs.splice(k, 1);
      continue;
    }
    const bandH = sg.line.band[1] - sg.line.band[0];
    const touched = want.some((w) => {
      /* The box must cover this printed line vertically as well as cross it
         horizontally: that is what separates a line of text from the surah
         title's frame, which no ayah owns. */
      const ov = Math.min(w.box[3] * PAGE_H, sg.line.band[1]) - Math.max(w.box[1] * PAGE_H, sg.line.band[0]);
      if (ov < bandH * 0.4) return false;
      return inkIn(pre[sg.li], Math.max(sg.seg.x0, w.box[0] * PAGE_W), Math.min(sg.seg.x1, w.box[2] * PAGE_W)) > 0;
    });
    if (!touched) segs.splice(k, 1);
  }
  if (!segs.length) return { built: 0, changed: [] };
  const inkOf = (si, wi) => {
    const s = segs[si];
    const b = want[wi].box;
    return inkIn(pre[s.li], Math.max(s.seg.x0, b[0] * PAGE_W), Math.min(s.seg.x1, b[2] * PAGE_W));
  };

  const N = segs.length;
  const M = want.length;
  const dp = Array.from({ length: N + 1 }, () => new Array(M + 1).fill(-Infinity));
  const back = Array.from({ length: N + 1 }, () => new Array(M + 1).fill(0));
  for (let j = 0; j <= M; j += 1) dp[0][j] = 0;
  for (let i = 1; i <= N; i += 1) {
    for (let j = 1; j <= M; j += 1) {
      const take = dp[i - 1][j - 1] === -Infinity ? -Infinity : dp[i - 1][j - 1] + inkOf(i - 1, j - 1);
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
  const owner = new Array(N).fill(-1);
  let i = N;
  let j = M;
  while (i > 0 && j > 0) {
    if (back[i][j] === 1) {
      owner[i - 1] = want[j - 1].index;
      i -= 1;
      j -= 1;
    } else {
      j -= 1;
    }
  }
  for (let k = 0; k < N; k += 1) if (owner[k] < 0) owner[k] = k > 0 ? owner[k - 1] : want[0]?.index ?? -1;

  /* One continuous band per printed line: from the ayah's first word on that
     line to its last, at one height for the whole page, so the band reads as a
     single mark rather than blocks (Amr, 25 Dec: «موحد مفيش قطع أو فصل»). */
  const bandHeights = lines.map((l) => l.band[1] - l.band[0]).sort((p, q) => p - q);
  const lineH = bandHeights.length ? bandHeights[Math.floor(bandHeights.length / 2)] : 100;
  const perAyah = new Map();
  segs.forEach((s, k) => {
    const index = owner[k];
    if (index < 0) return;
    const arr = perAyah.get(index) ?? [];
    const cy = (s.seg.y0 + s.seg.y1) / 2;
    arr.push({
      run: {
        x0: s.seg.x0,
        x1: s.seg.x1,
        y0: Math.max(0, Math.round(cy - lineH / 2)),
        y1: Math.min(PAGE_H - 1, Math.round(cy + lineH / 2)),
      },
    });
    perAyah.set(index, arr);
  });

  /* Reading order is the truth, so an ayah the assignment skipped takes the
     segment that sits between its neighbours' segments. */
  const taken = new Set();
  for (const arr of perAyah.values()) for (const g of arr) taken.add(`${g.run.y0}:${g.run.x0}`);
  list.forEach((entry, index) => {
    if (perAyah.has(index)) return;
    const before = new Set();
    const after = new Set();
    for (let k = index - 1; k >= 0; k -= 1) {
      const arr = perAyah.get(k);
      if (arr && arr.length) { for (const g of arr) before.add(`${g.run.y0}:${g.run.x0}`); break; }
    }
    for (let k = index + 1; k < list.length; k += 1) {
      const arr = perAyah.get(k);
      if (arr && arr.length) { for (const g of arr) after.add(`${g.run.y0}:${g.run.x0}`); break; }
    }
    const pos = (key) => segs.findIndex((sg) => sg.seg.runs.some((r) => `${r.y0}:${r.x0}` === key));
    const lo = Math.max(...[...before].map(pos).filter((v) => v >= 0), -1);
    const hi = Math.min(...[...after].map(pos).filter((v) => v >= 0), segs.length);
    for (let k = Math.max(0, lo + 1); k < Math.min(segs.length, hi); k += 1) {
      const sg = segs[k];
      if (sg.seg.runs.some((r) => taken.has(`${r.y0}:${r.x0}`))) continue;
      perAyah.set(index, sg.seg.runs.map((run) => ({ run })));
      for (const r of sg.seg.runs) taken.add(`${r.y0}:${r.x0}`);
      return;
    }
  });

  /* An ayah whose line was merged with its neighbour's (an ornament the raster
     does not separate) takes its own slice of that band, cut where its box ends
     and the neighbour's begins. */
  list.forEach((entry, index) => {
    if (perAyah.has(index)) return;
    let best = null;
    for (const [other, arr] of perAyah) {
      for (const g of arr) {
        const bandH = g.run.y1 - g.run.y0;
        for (const box of entry.r) {
          const by0 = box[1] * PAGE_H;
          const by1 = box[3] * PAGE_H;
          if (Math.min(by1, g.run.y1) - Math.max(by0, g.run.y0) < bandH * 0.3) continue;
          const bx0 = box[0] * PAGE_W;
          const bx1 = box[2] * PAGE_W;
          const ov = Math.min(bx1, g.run.x1) - Math.max(bx0, g.run.x0);
          if (ov > 0 && (!best || ov > best.ov)) best = { ov, other, g, box, bx0, bx1 };
        }
      }
    }
    if (!best) return;
    const own = list[best.other];
    const ownBox = own.r[0];
    const mineCx = (best.bx0 + best.bx1) / 2;
    const theirsCx = ((ownBox[0] + ownBox[2]) / 2) * PAGE_W;
    const edge = mineCx > theirsCx ? Math.max(best.g.run.x0, best.bx0) : Math.min(best.g.run.x1, best.bx1);
    const cut = Math.max(best.g.run.x0 + 1, Math.min(best.g.run.x1 - 1, Math.round(edge)));
    const mine = mineCx > theirsCx ? { x0: cut, x1: best.g.run.x1 } : { x0: best.g.run.x0, x1: cut };
    const theirs = mineCx > theirsCx ? { x0: best.g.run.x0, x1: cut } : { x0: cut, x1: best.g.run.x1 };
    if (mine.x1 - mine.x0 < 8 || theirs.x1 - theirs.x0 < 8) return;
    best.g.run = { ...best.g.run, x0: theirs.x0, x1: theirs.x1 };
    perAyah.set(index, [{ run: { ...best.g.run, x0: mine.x0, x1: mine.x1 } }]);
  });

  const changed = [];
  let built = 0;
  list.forEach((entry, index) => {
    const got = (perAyah.get(index) ?? []).sort((p, q) => p.run.y0 - q.run.y0 || q.run.x0 - p.run.x0);
    if (!got.length) return;
    const next = got.map(({ run }) => [
      +(run.x0 / PAGE_W).toFixed(4),
      +(run.y0 / PAGE_H).toFixed(4),
      +(run.x1 / PAGE_W).toFixed(4),
      +(run.y1 / PAGE_H).toFixed(4),
    ]);
    const before = JSON.stringify(entry.hl);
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
  console.log(`rectangles changed: ${changed.length}`);
  for (const ref of ["2:64", "2:30", "1:1"]) {
    const c = changed.find((x) => x.ref === ref);
    if (c) console.log(`  page ${c.page} ${ref}\n    was ${c.before}\n    now ${c.after}`);
  }
}

await main();
