/**
 * Shared raster analysis of the bundled mushaf pages.
 *
 * The highlight and its verifier both need the same three facts about a page:
 * where its printed lines are, where the ayah-number medallions sit, and how
 * the ink between those medallions splits into text segments. Keeping that
 * analysis in one place means the builder and the verifier disagree only about
 * what they measure, never about where the ink is.
 *
 * Everything is in page pixels on the 1280x2071 raster.
 */
import sharp from "sharp";
import path from "node:path";

export const PAGE_W = 1280;
export const PAGE_H = 2071;
/** Alpha above this is ink. */
export const INK = 40;
/** A printed line is taller than this many rows. */
export const MIN_BAND = 40;
/** Blank rows that separate two printed lines. */
const BAND_GAP = 3;
/** Word gaps stay under this; a bigger gap ends a text segment. */
export const SEG_GAP = 30;

export async function loadAlpha(pagesDir, n) {
  const { data: px, info } = await sharp(path.join(pagesDir, `${n}.webp`))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ch = info.channels;
  const a = new Uint8Array(PAGE_W * PAGE_H);
  for (let i = 0, p = 3; i < PAGE_W * PAGE_H; i += 1, p += ch) a[i] = px[p];
  return a;
}

/** Printed line bands: [y0, y1) rows of ink separated by blank rows. */
export function lineBands(a) {
  const prof = new Int32Array(PAGE_H);
  for (let y = 0; y < PAGE_H; y += 1) {
    let n = 0;
    const row = y * PAGE_W;
    for (let x = 40; x < PAGE_W - 40; x += 1) if (a[row + x] > INK) n += 1;
    prof[y] = n;
  }
  const bands = [];
  let start = -1;
  let blank = 0;
  for (let y = 0; y < PAGE_H; y += 1) {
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
  if (start >= 0 && PAGE_H - start > MIN_BAND) bands.push([start, PAGE_H]);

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

/**
 * Ayah-number medallions inside one band.
 *
 * A medallion is the one thing on a printed line that is both tall (it fills
 * the line) and encloses a large white area: the ring around the number. Words
 * never enclose more than a letter counter, and the ring's white gap is an
 * order of magnitude bigger, so an ink component with a ≥250px enclosed hole
 * identifies the ornament without guessing at its width or shape.
 */
export function medallions(a, band) {
  const [y0, y1] = band;
  const h = y1 - y0;
  if (h < 10) return [];
  const idx = (y, x) => (y - y0) * PAGE_W + x;
  const lab = new Int32Array(PAGE_W * h).fill(-1);
  const comps = [];
  for (let y = y0; y < y1; y += 1) {
    for (let x = 40; x < PAGE_W - 40; x += 1) {
      const i = idx(y, x);
      if (lab[i] !== -1 || a[y * PAGE_W + x] <= INK) continue;
      const id = comps.length;
      const stack = [i];
      lab[i] = id;
      let minx = x;
      let maxx = x;
      let miny = y;
      let maxy = y;
      let area = 0;
      while (stack.length) {
        const p = stack.pop();
        const py = Math.floor(p / PAGE_W) + y0;
        const px = p % PAGE_W;
        area += 1;
        if (px < minx) minx = px;
        if (px > maxx) maxx = px;
        if (py < miny) miny = py;
        if (py > maxy) maxy = py;
        if (py > y0 && a[(py - 1) * PAGE_W + px] > INK) {
          const q = idx(py - 1, px);
          if (lab[q] === -1) { lab[q] = id; stack.push(q); }
        }
        if (py < y1 - 1 && a[(py + 1) * PAGE_W + px] > INK) {
          const q = idx(py + 1, px);
          if (lab[q] === -1) { lab[q] = id; stack.push(q); }
        }
        if (px > 40 && a[py * PAGE_W + px - 1] > INK) {
          const q = idx(py, px - 1);
          if (lab[q] === -1) { lab[q] = id; stack.push(q); }
        }
        if (px < PAGE_W - 41 && a[py * PAGE_W + px + 1] > INK) {
          const q = idx(py, px + 1);
          if (lab[q] === -1) { lab[q] = id; stack.push(q); }
        }
      }
      comps.push({ id, minx, maxx, miny, maxy, area });
    }
  }
  /* Enclosed white regions: a white component that never reaches the band's
     own border is inside some ink. */
  const wl = new Int32Array(PAGE_W * h).fill(-1);
  const holes = [];
  for (let y = y0; y < y1; y += 1) {
    for (let x = 40; x < PAGE_W - 40; x += 1) {
      const i = idx(y, x);
      if (wl[i] !== -1 || a[y * PAGE_W + x] > INK) continue;
      const id = holes.length;
      const stack = [i];
      wl[i] = id;
      let minx = x;
      let maxx = x;
      let miny = y;
      let maxy = y;
      let area = 0;
      let touch = false;
      while (stack.length) {
        const p = stack.pop();
        const py = Math.floor(p / PAGE_W) + y0;
        const px = p % PAGE_W;
        area += 1;
        if (px < minx) minx = px;
        if (px > maxx) maxx = px;
        if (py < miny) miny = py;
        if (py > maxy) maxy = py;
        if (px <= 40 || px >= PAGE_W - 41 || py <= y0 || py >= y1 - 1) touch = true;
        if (py > y0 && a[(py - 1) * PAGE_W + px] <= INK) {
          const q = idx(py - 1, px);
          if (wl[q] === -1) { wl[q] = id; stack.push(q); }
        }
        if (py < y1 - 1 && a[(py + 1) * PAGE_W + px] <= INK) {
          const q = idx(py + 1, px);
          if (wl[q] === -1) { wl[q] = id; stack.push(q); }
        }
        if (px > 40 && a[py * PAGE_W + px - 1] <= INK) {
          const q = idx(py, px - 1);
          if (wl[q] === -1) { wl[q] = id; stack.push(q); }
        }
        if (px < PAGE_W - 41 && a[py * PAGE_W + px + 1] <= INK) {
          const q = idx(py, px + 1);
          if (wl[q] === -1) { wl[q] = id; stack.push(q); }
        }
      }
      holes.push({ minx, maxx, miny, maxy, area, touch });
    }
  }
  const out = [];
  for (const c of comps) {
    const cw = c.maxx - c.minx + 1;
    const ch = c.maxy - c.miny + 1;
    if (ch < h * 0.7 || cw < 40 || cw > 170) continue;
    let big = 0;
    for (const hole of holes) {
      if (hole.touch || hole.area < 250) continue;
      if (hole.minx >= c.minx && hole.maxx <= c.maxx && hole.miny >= c.miny && hole.maxy <= c.maxy) {
        if (hole.area > big) big = hole.area;
      }
    }
    if (big >= 250) out.push({ x0: c.minx, x1: c.maxx, y0: c.miny, y1: c.maxy });
  }
  out.sort((p, q) => p.x0 - q.x0);
  return out;
}

/**
 * The text segments of one printed line: the ink between medallions, split
 * where the gap is wider than a word space, each with its own ink rows.
 */
export function segments(a, band, meds) {
  const [y0, y1] = band;
  const blocked = new Uint8Array(PAGE_W);
  for (const m of meds) blocked.fill(1, m.x0, m.x1 + 1);
  const ink = new Uint8Array(PAGE_W);
  const top = new Int32Array(PAGE_W).fill(-1);
  const bottom = new Int32Array(PAGE_W).fill(-1);
  for (let x = 40; x < PAGE_W - 40; x += 1) {
    if (blocked[x]) continue;
    for (let y = y0; y < y1; y += 1) {
      if (a[y * PAGE_W + x] > INK) {
        ink[x] = 1;
        if (top[x] < 0) top[x] = y;
        bottom[x] = y;
      }
    }
  }
  const out = [];
  let x = 40;
  while (x < PAGE_W - 40) {
    if (!ink[x]) { x += 1; continue; }
    let s = x;
    let e = x;
    let gap = 0;
    for (; x < PAGE_W - 40; x += 1) {
      /* An ayah number always ends the segment it follows, however narrow the
         medallion is: bridging it would put the ornament inside the band. */
      if (blocked[x]) break;
      if (ink[x]) { e = x; gap = 0; } else if (++gap > SEG_GAP) break;
    }
    let t = y1;
    let b = y0;
    let px = 0;
    for (let cx = s; cx <= e; cx += 1) {
      if (!ink[cx]) continue;
      if (top[cx] < t) t = top[cx];
      if (bottom[cx] > b) b = bottom[cx];
      for (let y = top[cx]; y <= bottom[cx]; y += 1) if (a[y * PAGE_W + cx] > INK) px += 1;
    }
    out.push({ x0: s, x1: e, y0: t, y1: b, ink: px });
  }
  return out;
}

/** Every band of a page with its medallions and text segments. */
export function analyzePage(a) {
  const bands = lineBands(a);
  return bands.map((band) => {
    const meds = medallions(a, band);
    return { band, meds, segs: segments(a, band, meds) };
  });
}
