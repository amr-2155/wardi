/**
 * Per-ayah tap targets on the raster mushaf pages.
 *
 * The pages are 1280x2071 images of the KFGQPC Madani mushaf, so the app cannot
 * derive which ayah sits under a finger from the text alone. `public/quran/ayah-map.json`
 * carries one rectangle set per ayah per page, already normalised to 0..1 of the
 * page image and calibrated against that page's own printed lines by
 * `scripts/build-ayah-map.mjs` (geometry: quran-ws/quran-svg, CC BY 4.0).
 *
 * A tap resolves to exactly ONE ayah: rectangles never share a point in the data,
 * and if calibration ever makes two overlap, the tighter (smaller) rectangle wins
 * so the answer stays single and deterministic. A tap that lands on no rectangle
 * resolves to null, and the caller keeps its previous behaviour for that spot.
 */

export type AyahRect = [number, number, number, number];

export type AyahHitEntry = {
  /** Surah number. */
  s: number;
  /** Ayah number inside the surah. */
  a: number;
  /** Rectangles as [x0, y0, x1, y1], normalised to 0..1 of the page image. */
  r: AyahRect[];
  /** Tight highlight rectangles (hug the ayah text, stop before ornaments). */
  h?: AyahRect[];
  /** Thin one-line-high highlight snapped to the printed line (1.5.21). */
  t?: AyahRect[];
  /** Full-line highlight (1.0.16): every line the ayah is printed on, from the
      line's own ink top to its ink bottom, clipped horizontally to this ayah's
      own words — it covers the whole ayah and stops before the ayah number and
      before the next ayah's first letter. */
  hl?: AyahRect[];
};

export type AyahPageMap = Record<string, AyahHitEntry[]>;

const MAP_URL = "/quran/ayah-map.json";

let cached: AyahPageMap | null = null;
let inFlight: Promise<AyahPageMap | null> | null = null;

/** Loads (once) the tap map. Safe to call from an effect; failures resolve to null. */
export function loadAyahMap(): Promise<AyahPageMap | null> {
  if (cached) return Promise.resolve(cached);
  if (inFlight) return inFlight;
  inFlight = fetch(MAP_URL)
    .then((res) => (res.ok ? (res.json() as Promise<{ pages: AyahPageMap }>) : null))
    .then((data) => {
      cached = data?.pages ?? null;
      inFlight = null;
      return cached;
    })
    .catch(() => {
      inFlight = null;
      return null;
    });
  return inFlight;
}

/** The map if it has already loaded, without starting a fetch. */
export function peekAyahMap(): AyahPageMap | null {
  return cached;
}

/**
 * The one ayah printed at this point of this page, as "surah:ayah", or null when
 * the point falls outside every ayah rectangle. `nx`/`ny` are 0..1 across the
 * displayed page image.
 */
export function ayahAt(
  map: AyahPageMap | null,
  page: number | null,
  nx: number,
  ny: number,
): string | null {
  if (!map || page === null) return null;
  const list = map[String(page)];
  if (!list || list.length === 0) return null;
  let bestRef: string | null = null;
  let bestArea = Infinity;
  for (const entry of list) {
    for (const r of entry.r) {
      if (nx < r[0] || nx > r[2] || ny < r[1] || ny > r[3]) continue;
      const area = (r[2] - r[0]) * (r[3] - r[1]);
      if (area < bestArea) {
        bestArea = area;
        bestRef = `${entry.s}:${entry.a}`;
      }
    }
  }
  return bestRef;
}

/**
 * The rectangles of one ayah on one page, or an empty list when the map has no
 * entry for it. Used to draw the highlight under the ayah being recited or
 * tapped, so the reader can see which printed ayah the app means.
 */
export function rectsFor(
  map: AyahPageMap | null,
  page: number | null,
  ref: string | null,
): AyahRect[] {
  if (!map || page === null || !ref) return [];
  const [surah, ayah] = ref.split(":").map(Number);
  const list = map[String(page)];
  if (!list) return [];
  const entry = list.find((e) => e.s === surah && e.a === ayah);
  return entry ? (entry.hl ?? entry.t ?? entry.h ?? entry.r) : [];
}
