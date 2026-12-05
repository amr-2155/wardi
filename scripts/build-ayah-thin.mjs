#!/usr/bin/env node
/**
 * Adds "t", a thin one-line-high highlight, to every rectangle of every ayah in
 * public/quran/ayah-map.json (Amr, 1.5.21: the highlight must be light, thin,
 * sit exactly on the ayah and never touch the neighbouring lines or ayah
 * numbers).
 *
 * Why 1.5.17's "h" was still wrong: its vertical extent was "the ink rows
 * inside the tap rectangle", but the tap rectangles sit about 0.013 of the page
 * height lower than the printed lines, so the window also swallowed ink from
 * the line below and the box came out 0.078 tall for a 0.0636 line pitch,
 * overlapping the next line. Here the vertical extent comes from the printed
 * lines themselves: the page's ink rows are grouped into line bands, each
 * rectangle snaps to the band whose centre is nearest, and the highlight is a
 * thin core of that band. Horizontal extent stays "h" (stops before ornaments).
 * Usage: node scripts/build-ayah-thin.mjs
 */
import fs from "node:fs";
import sharp from "sharp";

const W = 1280;
const H = 2071;
const FILE = "public/quran/ayah-map.json";
const data = JSON.parse(fs.readFileSync(FILE, "utf8"));
const HALF = 30; // px on the 2071 raster: highlight is 60px (0.029) tall
let snapped = 0;
let kept = 0;

for (const [pg, list] of Object.entries(data.pages)) {
  const { data: px } = await sharp(`public/quran/pages/${pg}.webp`)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const prof = new Int32Array(H);
  for (let y = 0; y < H; y++) {
    let n = 0;
    for (let x = 80; x < W - 80; x += 1) if (px[(y * W + x) * 4 + 3] > 40) n++;
    prof[y] = n;
  }
  const bands = [];
  let s = -1;
  for (let y = 0; y <= H; y++) {
    const on = y < H && prof[y] > 6;
    if (on && s < 0) s = y;
    if (!on && s >= 0) {
      if (y - s > 40) bands.push([s, y]);
      s = -1;
    }
  }
  // The tap rectangles sit a little lower than the printed lines; measure that
  // shift on this page (median distance to the nearest line band) and undo it.
  const nearest = (y) => {
    let best = null;
    let bd = Infinity;
    for (const b of bands) {
      const d = Math.abs((b[0] + b[1]) / 2 - y);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  };
  const diffs = [];
  for (const e of list)
    for (const r of e.r) {
      const y = ((r[1] + r[3]) / 2) * H;
      const b = nearest(y);
      if (b) diffs.push(y - (b[0] + b[1]) / 2);
    }
  diffs.sort((a, b) => a - b);
  const shift = diffs.length ? diffs[Math.floor(diffs.length / 2)] : 0;
  for (const e of list) {
    const base = e.h ?? e.r;
    e.t = base.map((q, i) => {
            const rcy = ((e.r[i][1] + e.r[i][3]) / 2) * H - shift;
      const best = nearest(rcy);
      const bd = best ? Math.abs((best[0] + best[1]) / 2 - rcy) : Infinity;
      if (!best || bd > 60) {
        kept++;
        return [q[0], +((rcy - HALF) / H).toFixed(4), q[2], +((rcy + HALF) / H).toFixed(4)];
      }
      snapped++;
      const c = (best[0] + best[1]) / 2;
      const half = Math.min(HALF, (best[1] - best[0]) / 2 - 4);
      return [q[0], +((c - half) / H).toFixed(4), q[2], +((c + half) / H).toFixed(4)];
    });
  }
}
fs.writeFileSync(FILE, JSON.stringify(data));
console.log(`snapped ${snapped}, kept ${kept}`);
