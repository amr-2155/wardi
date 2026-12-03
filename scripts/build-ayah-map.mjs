#!/usr/bin/env node
/**
 * Builds public/quran/ayah-map.json: per-page, per-ayah tap rectangles for the
 * bundled mushaf pages.
 *
 * Source geometry: the quran-ws/quran-svg repository, mushafs/hafs/kfqc/json/NNN.json
 *   https://github.com/quran-ws/quran-svg
 *   Licence: CC BY 4.0 for the metadata and polygon layer (MIT for the tools),
 *   with attribution waived for use inside a product (per that repo's README).
 * Each file holds one polygon per ayah printed on that page, in the mushaf's own
 * page space (about 345 x 550 units, y growing downward).
 *
 * The bundled pages are 1280x2071 WebP rasters of the same KFGQPC Madani mushaf,
 * so the geometry is calibrated per page against the page's own ink:
 *   - x: the page's widest printed line sets the scale, its left edge the offset
 *   - y: the first and last printed text line set the scale and offset
 * Surah-heading ornaments are excluded from both anchors (they are wider and
 * taller than a text line, and no ayah lives in them).
 *
 * Output shape:
 *   { "<page>": [ { "s": surah, "a": ayah, "r": [[x0,y0,x1,y1], ...] }, ... ] }
 * with every coordinate normalised to 0..1 of the page image. An ayah that wraps
 * across lines carries one rectangle per line, so a tap anywhere on its printed
 * text resolves to that one ayah.
 *
 * Usage: node scripts/build-ayah-map.mjs [--src <dir with NNN.json>]
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

const PAGE_W = 1280;
const PAGE_H = 2071;
const argSrc = process.argv.indexOf("--src");
const SRC = argSrc > -1 ? process.argv[argSrc + 1] : path.join(os.homedir(), "ayah-rects");
const OUT = path.join("public", "quran", "ayah-map.json");

function parseRects(poly) {
  const out = [];
  const s = poly.trim();
  if (s.startsWith("M")) {
    for (const sub of s.split("Z")) {
      const nums = (sub.match(/-?\d+(\.\d+)?/g) || []).map(Number);
      if (nums.length < 4) continue;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i + 1 < nums.length; i += 2) {
        x0 = Math.min(x0, nums[i]); x1 = Math.max(x1, nums[i]);
        y0 = Math.min(y0, nums[i + 1]); y1 = Math.max(y1, nums[i + 1]);
      }
      out.push([x0, y0, x1, y1]);
    }
  } else {
    // Orthogonal polygon as "x,y x,y ..." (may be L-shaped): split into bands.
    const nums = s.split(/[\s,]+/).filter(Boolean).map(Number);
    const pts = [];
    for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
    const ylev = [...new Set(pts.map((p) => p[1]))].sort((a, b) => a - b);
    for (let i = 0; i + 1 < ylev.length; i++) {
      const y0 = ylev[i], y1 = ylev[i + 1];
      const xs = pts.filter((p) => Math.abs(p[1] - y0) < 1e-6 || Math.abs(p[1] - y1) < 1e-6).map((p) => p[0]);
      if (xs.length >= 2) out.push([Math.min(...xs), y0, Math.max(...xs), y1]);
    }
  }
  return out;
}

async function bands(n) {
  const { data, info } = await sharp(path.join("public/quran/pages", `${n}.webp`))
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, ch = info.channels;
  const cnt = new Int32Array(H), mn = new Int32Array(H).fill(W), mx = new Int32Array(H).fill(-1);
  for (let y = 0; y < H; y++) {
    let c = 0, a = W, b = -1;
    const off = y * W * ch;
    for (let x = 0; x < W; x++) {
      if (data[off + x * ch + 3] > 12) { c++; if (x < a) a = x; if (x > b) b = x; }
    }
    cnt[y] = c; mn[y] = a; mx[y] = b;
  }
  const raw = [];
  let cur = null;
  for (let y = 0; y < H; y++) {
    if (cnt[y] > 3) { if (!cur) cur = { y0: y, y1: y }; else cur.y1 = y; }
    else if (cur) { raw.push(cur); cur = null; }
  }
  if (cur) raw.push(cur);
  const merged = [];
  for (const b of raw) {
    const last = merged[merged.length - 1];
    if (last && b.y0 - last.y1 < 6) last.y1 = b.y1; else merged.push({ ...b });
  }
  for (const b of merged) {
    let a = W, z = -1;
    for (let y = b.y0; y <= b.y1; y++) { if (mn[y] < a) a = mn[y]; if (mx[y] > z) z = mx[y]; }
    b.x0 = a; b.x1 = z + 1;
  }
  return { W, bands: merged };
}

const map = {};
let pages = 0, ayahs = 0, rects = 0;
for (let n = 1; n <= 604; n++) {
  const file = path.join(SRC, `${String(n).padStart(3, "0")}.json`);
  if (!fs.existsSync(file)) throw new Error(`missing source geometry for page ${n}: ${file}`);
  const entries = JSON.parse(fs.readFileSync(file, "utf8"));
  const { W, bands: all } = await bands(n);
  // Drop surah-heading ornaments from the CALIBRATION anchors: wider than 85%
  // of the page and taller than a line. The split below still clips against
  // every band (`all`): a heavy ink line can outgrow 125px (page 103 line 2 is
  // 126px) and must not lose its strip, and no ayah rect ever covers a real
  // ornament, so the extra bands cannot invent a strip.
  const text = all.filter((b) => !((b.y1 - b.y0) > 125 && (b.x1 - b.x0) > 0.85 * W));
  if (text.length === 0) throw new Error(`no printed text found on page ${n}`);

  let px0 = Infinity, py0 = Infinity, px1 = -Infinity, py1 = -Infinity;
  for (const e of entries) {
    e.rs = parseRects(e.polygon).filter((r) => r[3] - r[1] >= 2.5);
    for (const r of e.rs) {
      px0 = Math.min(px0, r[0]); py0 = Math.min(py0, r[1]);
      px1 = Math.max(px1, r[2]); py1 = Math.max(py1, r[3]);
    }
  }
  const widest = text.reduce((a, c) => ((c.x1 - c.x0) > (a.x1 - a.x0) ? c : a), text[0]);
  /* This page's typical line height: the modal ink-band height, 10px buckets. */
  const buckets = new Map();
  for (const b of text) {
    const k = Math.round((b.y1 - b.y0) / 10);
    buckets.set(k, (buckets.get(k) || 0) + 1);
  }
  const modalH = [...buckets.entries()].sort((a, b) => b[1] - a[1])[0][0] * 10;
  const sx = (widest.x1 - widest.x0) / (px1 - px0);
  const tx = widest.x0 - px0 * sx;
  const iy0 = text[0].y0, iy1 = text[text.length - 1].y1;
  const sy = (iy1 - iy0) / (py1 - py0);
  const ty = iy0 - py0 * sy;

  map[n] = entries.map((e) => {
    const out = [];
    for (const r of e.rs) {
      const X0 = tx + r[0] * sx, Y0 = ty + r[1] * sy, X1 = tx + r[2] * sx, Y1 = ty + r[3] * sy;
      /* The source polygons merge contiguous full-width lines of one ayah into
         a single tall block. Split those back into one strip per printed line
         (clipped to the line's own ink, plus a 2px breath) so the highlight
         hugs the text instead of painting a wide block. */
      const lines = all.filter((b) => b.y1 > Y0 + 1 && b.y0 < Y1 - 1);
      if (lines.length <= 1) out.push([X0, Y0, X1, Y1]);
      else for (const b of lines) out.push([X0, Math.max(Y0, b.y0 - 2), X1, Math.min(Y1, b.y1 + 2)]);
    }
    /* A line's ink can arrive as two bands (superscript marks detached from
       the letters): re-join a strip far thinner than this page's typical line
       with its close neighbour. Real lines are never slivers, so the modal
       band height is the honest ruler. */
    out.sort((a, b) => a[1] - b[1]);
    const merged = [];
    for (const q of out) {
      const last = merged[merged.length - 1];
      const thin = (r) => r[3] - r[1] < modalH * 0.4;
      if (last && q[1] - last[3] <= modalH * 0.6 && Math.abs(q[0] - last[0]) <= 4 && Math.abs(q[2] - last[2]) <= 4 && (thin(q) || thin(last))) {
        last[3] = Math.max(last[3], q[3]);
      } else merged.push([...q]);
    }
    return {
      s: e.surahNumber,
      a: e.ayahNumber,
      r: merged.map((q) => [
        +(q[0] / PAGE_W).toFixed(4),
        +(q[1] / PAGE_H).toFixed(4),
        +(q[2] / PAGE_W).toFixed(4),
        +(q[3] / PAGE_H).toFixed(4),
      ]),
    };
  });
  pages++; ayahs += map[n].length; rects += map[n].reduce((s, e) => s + e.r.length, 0);
}

fs.writeFileSync(OUT, JSON.stringify({ pages: map }));
console.log(`wrote ${OUT}: ${pages} pages, ${ayahs} ayahs, ${rects} rectangles, ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`);
