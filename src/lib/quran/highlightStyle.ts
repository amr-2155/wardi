/**
 * The ayah highlight's look, as three interchangeable presets.
 *
 * Amr asked for a band that fills the ayah's width and stays thin inside the
 * text: "خليه شفاف شوية ويملى الاية كاملة … الحجم بتاعه يكون رفيع". The three
 * presets below are the same shape at three weights, so choosing one is a
 * single flag change (HIGHLIGHT_STYLE) — no code fork, no second component.
 *
 * Height is a share of the printed line's own ink height, not a fixed pixel
 * size: the page is scaled to the screen, so a fixed px band would be fat on a
 * small phone and thin on a tablet. `bandPx` converts the share to the exact
 * pixel height of the rendered page, which on a 412px-wide screen gives the
 * numbers in HIGHLIGHT_412_PX (computed from the page's line heights).
 */

export type HighlightStyleId = "a" | "b" | "c";

export type HighlightStyle = {
  /** Share of the printed line's ink height that the band covers. */
  heightRatio: number;
  /** Band opacity (0..1) of the gold fill. */
  opacity: number;
  /** Fill colour. */
  color: string;
};

export const HIGHLIGHT_STYLES: Record<HighlightStyleId, HighlightStyle> = {
  /* a — the fattest: three quarters of the text height, a quarter opacity. */
  a: { heightRatio: 0.75, opacity: 0.25, color: "#d9b878" },
  /* b — the middle, and the one Instinct recommended. */
  b: { heightRatio: 0.6, opacity: 0.2, color: "#d9b878" },
  /* c — the thinnest: under half the text height, lightest wash. */
  c: { heightRatio: 0.45, opacity: 0.15, color: "#d9b878" },
};

/** The one switch: change this value to change the app's highlight style. */
export const HIGHLIGHT_STYLE: HighlightStyleId = "b";

/** Corner radius of the band, in CSS pixels. */
export const HIGHLIGHT_RADIUS_PX = 4;

/** Width of the reference phone screen the pixel heights are quoted at. */
export const REFERENCE_SCREEN_WIDTH = 412;

export function highlightStyle(id: HighlightStyleId = HIGHLIGHT_STYLE): HighlightStyle {
  return HIGHLIGHT_STYLES[id] ?? HIGHLIGHT_STYLES.b;
}

/**
 * The band's height in CSS pixels for one printed line.
 * `lineHeightPx` is the line's own ink height as it is drawn on screen.
 */
export function bandPx(lineHeightPx: number, id: HighlightStyleId = HIGHLIGHT_STYLE): number {
  return Math.max(1, Math.round(lineHeightPx * highlightStyle(id).heightRatio));
}

/** The band's fill, as a CSS colour. */
export function bandFill(id: HighlightStyleId = HIGHLIGHT_STYLE): string {
  const s = highlightStyle(id);
  const n = parseInt(s.color.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${s.opacity})`;
}
