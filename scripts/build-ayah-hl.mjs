#!/usr/bin/env node
/**
 * Adds a tight highlight rectangle set ("h") to every ayah in
 * public/quran/ayah-map.json. The tap rectangles ("r") stay as they are: they
 * are line boxes whose left/right edges cut through ayah-end ornaments and the
 * neighbouring ayah's words, which is right for hit-testing but wrong for a
 * highlight (Amr, 1.5.17: fit the ayah exactly, never over the ayah number).
 *
 * For each rectangle of an ayah, on the 1280x2071 page raster:
 *  - horizontally: the ayah-end ornament (a ~100px ink block) bounds the ayah.
 *    The last rectangle ends at the right edge of its own ornament's far side
 *    (the highlight stops before the number); the first rectangle of an ayah
 *    that starts mid-line stops before the previous ayah's ornament.
 *  - then both ends are pulled in to the real ink, and the vertical extent is
 *    the ink rows inside that window, so the box hugs the text.
 * Usage: node scripts/build-ayah-hl.mjs
 */
import fs from "node:fs";
import sharp from "sharp";

const W = 1280;
const H = 2071;
const FILE = "public/quran/ayah-map.json";
const ORN = JSON.parse(fs.readFileSync("scripts/ayah-orns.json", "utf8"));
const data = JSON.parse(fs.readFileSync(FILE, "utf8"));
const INK = 40;
const PAD = 3;

async function main() {
  let ornamentFound = 0;
  let ornamentExpected = 0;
  for (const [pg, list] of Object.entries(data.pages)) {
    const { data: px } = await sharp(`public/quran/pages/${pg}.webp`)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const ink = (x, y) => px[(y * W + x) * 4 + 3] > INK;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    /** Ink columns in [x0,x1) over rows [y0,y1), grouped into clusters (gap >= 3). */
    const clusters = (x0, x1, y0, y1) => {
      const col = [];
      for (let x = x0; x < x1; x++) {
        let n = 0;
        for (let y = y0; y < y1; y++) if (ink(x, y)) n++;
        col.push(n);
      }
      const out = [];
      let i = 0;
      while (i < col.length) {
        if (col[i] === 0) { i++; continue; }
        let s = i, e = i, gap = 0;
        for (; i < col.length; i++) {
          if (col[i] > 0) { e = i; gap = 0; } else if (++gap >= 3) break;
        }
        out.push([x0 + s, x0 + e]);
      }
      return out;
    };
    const isOrn = (c) => c[1] - c[0] + 1 >= 90 && c[1] - c[0] + 1 <= 110;
    for (const e of list) {
      const rects = e.r.map((r) => [
        clamp(Math.round(r[0] * W), 0, W),
        clamp(Math.round(r[1] * H), 0, H),
        clamp(Math.round(r[2] * W), 0, W),
        clamp(Math.round(r[3] * H), 0, H),
      ]);
      const h = [];
      rects.forEach((q, idx) => {
        let [x0, y0, x1, y1] = q;
        // wide window so an ornament cut by the tap rect edge is still whole
        const orns = (ORN[pg] || [])
          .filter((o) => o[3] > y0 && o[2] < y1 && (o[2] + o[3]) / 2 > y0 && (o[2] + o[3]) / 2 < y1)
          .map((o) => [o[0], o[1]]);
        if (idx === rects.length - 1) {
          ornamentExpected++;
          // own ornament: the leftmost one at the left end (RTL: the ayah ends there)
          const own = orns.find((c) => (c[0] + c[1]) / 2 >= x0 - 60 && (c[0] + c[1]) / 2 < x1 - 20);
          if (own) { x0 = Math.max(x0, own[1] + 1); ornamentFound++; }
        }
        if (idx === 0 && x1 < Math.round(0.93 * W)) {
          // previous ayah's ornament sits at the right end of this first rect
          const prev = orns.filter((c) => (c[0] + c[1]) / 2 >= x1 - 60 && (c[0] + c[1]) / 2 <= x1 + 60).pop();
          if (prev && prev[0] > x0) x1 = Math.min(x1, prev[0] - 1);
        }
        if (x1 - x0 < 8) { h.push(null); return; }
        // pull in to real ink, vertical extent from ink rows
        let ax0 = x1, ax1 = x0, ay0 = y1, ay1 = y0;
        for (let y = y0; y < y1; y++) {
          let n = 0;
          for (let x = x0; x < x1; x++) {
            if (ink(x, y)) {
              n++;
              if (x < ax0) ax0 = x;
              if (x > ax1) ax1 = x;
            }
          }
          if (n >= 3) { if (y < ay0) ay0 = y; if (y > ay1) ay1 = y; }
        }
        if (ax1 <= ax0 || ay1 <= ay0) { h.push(null); return; }
        h.push([
          +((ax0 - PAD) / W).toFixed(4),
          +((ay0 - PAD) / H).toFixed(4),
          +((ax1 + PAD) / W).toFixed(4),
          +((ay1 + PAD) / H).toFixed(4),
        ]);
      });
      e.h = h.map((v, i) => v ?? e.r[i]);
    }
  }
  fs.writeFileSync(FILE, JSON.stringify(data));
  console.log(`last-rect ornaments found ${ornamentFound}/${ornamentExpected}`);
}
main();
