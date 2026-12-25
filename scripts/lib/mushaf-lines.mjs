/**
 * Shared raster analysis of the bundled mushaf pages.
 *
 * The highlight builder and its verifier both need the same three facts about a
 * page: where its printed lines are, where the ayah-number medallions sit, and
 * how the ink between those medallions splits into text segments. Keeping that
 * analysis in one place means the two disagree only about what they measure,
 * never about where the ink is.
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
export const SEG_GAP = 80;
/** A highlight run breaks where the gap is wider than a word space: the band
    sits on the ayah's own words, never on the empty paper between them. */
export const RUN_GAP = 16;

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
     came out as one band. Split any band that is far taller than the page's own
     line into equal lines. */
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
 * The number sits inside a ring, and the ring is the one thing on a printed
 * line that both encloses a large white area and fills the line's height. The
 * ring often touches the word beside it, so an ink *component* is not a usable
 * unit: the medallion and its neighbour merge into one blob, which is why the
 * first version missed the ornaments that sit against a word. This looks for
 * the enclosed white region instead, takes the stroke around it, and asks the
 * line's own ink to confirm the shape: a ring has ink above and below the hole
 * at the line's top and bottom rows; a letter's counter has the letter's body
 * around it, which never reaches both edges of the line.
 */
export function medallions(a, band) {
  const [y0, y1] = band;
  const h = y1 - y0;
  if (h < 10) return [];
  const idx = (y, x) => (y - y0) * PAGE_W + x;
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
  /* One ornament can hand back two holes when a printed rule crosses its
     middle (the sajda lines do exactly that), or when a word touches the ring
     and splits the opening. Two openings that share their columns and sit a
     few rows apart are one medallion, so they are joined before the shape
     tests rather than after them. */
  const joinSplit = (list) => {
    const out = [];
    for (const h of list) {
      let merged = false;
      for (const o of out) {
        const ox = Math.min(o.maxx, h.maxx) - Math.max(o.minx, h.minx) + 1;
        const narrow = Math.min(o.maxx - o.minx, h.maxx - h.minx) + 1;
        const gapY = Math.max(o.miny, h.miny) - Math.min(o.maxy, h.maxy);
        const w = Math.max(o.maxx, h.maxx) - Math.min(o.minx, h.minx) + 1;
        const hh = Math.max(o.maxy, h.maxy) - Math.min(o.miny, h.miny) + 1;
        if (ox >= narrow * 0.6 && gapY <= 8 && gapY >= -6 && w <= 150 && hh <= 150) {
          o.minx = Math.min(o.minx, h.minx);
          o.maxx = Math.max(o.maxx, h.maxx);
          o.miny = Math.min(o.miny, h.miny);
          o.maxy = Math.max(o.maxy, h.maxy);
          o.area += h.area;
          merged = true;
          break;
        }
      }
      if (!merged) out.push({ ...h });
    }
    return out;
  };
  const joined = joinSplit(holes);

  const rowInk = (x, ya, yb) => {
    for (let y = Math.max(y0, ya); y <= Math.min(y1 - 1, yb); y += 1) if (a[y * PAGE_W + x] > INK) return true;
    return false;
  };
  const edgeRows = Math.max(5, Math.round(h * 0.3));
  const out = [];
  for (const hole of joined) {
    if (hole.touch || hole.area < 60) continue;
    const hw = hole.maxx - hole.minx + 1;
    const hh = hole.maxy - hole.miny + 1;
    if (hw < 8 || hh < 8) continue;
    /* The ring: the hole plus one stroke around it, and no more — the word
       beside the medallion must stay outside the box. */
    const pad = 10;
    const x0 = Math.max(40, hole.minx - pad);
    const x1 = Math.min(PAGE_W - 41, hole.maxx + pad);
    if (x1 - x0 + 1 > 240) continue;
    /* The ring's own vertical extent, so the box is the medallion's box. */
    let ty = y1;
    let by = y0;
    for (let x = x0; x <= x1; x += 1) {
      for (let y = y0; y < y1; y += 1) {
        if (a[y * PAGE_W + x] > INK) {
          if (y < ty) ty = y;
          if (y > by) by = y;
        }
      }
    }
    const ringH = by - ty + 1;
    const ringW = x1 - x0 + 1;
    /* A medallion is round and tall: about as tall as it is wide, and taller
       than half the line. A letter's counter sits in a wide, short letter body
       and fails both. This replaced a test on the band's own top and bottom
       rows, which missed every ornament on the dense pages of juz 30, where
       the ring is shorter than the line's full ink height. */
    if (ringH < h * 0.4) continue;
    if (ringH / ringW < 0.55 || ringH / ringW > 1.9) continue;
    out.push({ x0, x1, y0: ty, y1: by });
  }
  /* Two holes inside one ring are one medallion. */
  out.sort((p, q) => p.x0 - q.x0);
  const merged = [];
  for (const m of out) {
    const last = merged[merged.length - 1];
    if (last && m.x0 <= last.x1 + 4) {
      last.x1 = Math.max(last.x1, m.x1);
      last.y0 = Math.min(last.y0, m.y0);
      last.y1 = Math.max(last.y1, m.y1);
    } else merged.push({ ...m });
  }
  return merged;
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
    for (let cx = s; cx <= e; cx += 1) {
      if (!ink[cx]) continue;
      if (top[cx] < t) t = top[cx];
      if (bottom[cx] > b) b = bottom[cx];
    }
    /* The segment's own word runs: a highlight is drawn per run, so the band
       covers the words and leaves the paper between them alone. */
    const runs = [];
    let rs = -1;
    let re = -1;
    let gap2 = 0;
    const flush = () => {
      if (rs < 0) return;
      let rt = y1;
      let rb = y0;
      for (let q = rs; q <= re; q += 1) {
        if (!ink[q]) continue;
        if (top[q] < rt) rt = top[q];
        if (bottom[q] > rb) rb = bottom[q];
      }
      runs.push({ x0: rs, x1: re, y0: rt, y1: rb });
      rs = -1;
      re = -1;
      gap2 = 0;
    };
    for (let cx = s; cx <= e; cx += 1) {
      if (ink[cx]) {
        if (rs < 0) rs = cx;
        re = cx;
        gap2 = 0;
      } else if (rs >= 0) {
        gap2 += 1;
        if (gap2 > RUN_GAP) flush();
      }
    }
    flush();
    out.push({ x0: s, x1: e, y0: t, y1: b, runs });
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
