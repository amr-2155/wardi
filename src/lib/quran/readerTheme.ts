"use client";

export type MushafThemeId = "ivory" | "yellow" | "white" | "sepia" | "dark" | "midnight" | "warm";

/** Reading fit: how the page fills the screen (see globals.css .mushaf-stage). */
export type MushafFitId = "page" | "full" | "width" | "cozy" | "auto";

export const THEME_KEY = "ward:v2:mushaf:theme";

export interface MushafTheme {
  id: MushafThemeId;
  /** The theme's own paper tone — the loading skeleton and the swatch use it. */
  page: string;
  /** The theme's own printed-ink tone, so a swatch can show both. */
  ink: string;
}

/* Three sheets only: white, ivory and dark. `loadMushafTheme` checks the
   stored id against this list, so anyone who had one of the retired sheets
   (yellow, sepia, midnight) opens on ivory instead. */
export const MUSHAF_THEMES: MushafTheme[] = [
  { id: "white", page: "#ffffff", ink: "#23231f" },
  { id: "ivory", page: "#faf4e3", ink: "#463a20" },
  { id: "dark", page: "#24201c", ink: "#f2efe4" },
  /* The night sheet the reader opens on when the app itself is dark: warm
     charcoal paper rather than black, with cream ink — long reading at night
     without the glare of a white page or the flatness of pure black. */
  { id: "warm", page: "#241d17", ink: "#f0e6d2" },
];

/* The reader opens on warm ivory paper, the calm cream-and-gold surface people
   recognise from modern Quran apps. The darker sheets are still one tap away in
   the appearance sheet, but they are no longer the first thing a new reader
   sees. */
export const DEFAULT_MUSHAF_THEME: MushafThemeId = "ivory";

/** True for any sheet whose page is dark, so the page image is inverted. */
export function isDarkMushafTheme(id: MushafThemeId): boolean {
  return id === "dark" || id === "warm";
}

/**
 * The sheet the reader opens on (Amr, 30 Dec 2026).
 *
 * A sheet the reader picked themselves always wins and keeps winning until they
 * change it. With nothing stored, the reader follows the app: light keeps the
 * ivory page it has always had, and night or pure black opens on the warm dark
 * sheet instead of flashing a white page at midnight.
 */
/**
 * Whether the app itself is dark right now.
 *
 * The `.dark` class is only one of the ways: pure black is its own class, and
 * charcoal is a palette that is dark without being a mode. Reading only
 * `.dark` left the mushaf opening on an ivory page inside a black or charcoal
 * app — the brightest thing on a screen the reader chose for being dark.
 */
export function appIsDark(): boolean {
  const el = document.documentElement;
  return (
    el.classList.contains("dark") ||
    el.classList.contains("black") ||
    el.dataset.palette === "charcoal"
  );
}

export function resolveMushafTheme(): MushafThemeId {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (raw) {
      const id = JSON.parse(raw) as MushafThemeId;
      if (MUSHAF_THEMES.some((t) => t.id === id)) return id;
    }
  } catch {
    /* fall through to the app mode */
  }
  try {
    return appIsDark() ? "warm" : DEFAULT_MUSHAF_THEME;
  } catch {
    return DEFAULT_MUSHAF_THEME;
  }
}

export function loadMushafTheme(): MushafThemeId {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (!raw) return DEFAULT_MUSHAF_THEME;
    const id = JSON.parse(raw) as MushafThemeId;
    return MUSHAF_THEMES.some((t) => t.id === id) ? id : DEFAULT_MUSHAF_THEME;
  } catch {
    return DEFAULT_MUSHAF_THEME;
  }
}

export function saveMushafTheme(id: MushafThemeId): void {
  try {
    localStorage.setItem(THEME_KEY, JSON.stringify(id));
  } catch {
    /* ignore */
  }
}

export const FIT_KEY = "ward:v2:mushaf:fit";

export const MUSHAF_FITS: MushafFitId[] = ["page", "full", "width", "cozy", "auto"];

/* The stage between the pinned bars must show the whole page with its edges
   intact (a printed mushaf, not a cropped screenshot), so the default fit is
   "page". "full" stays available in the appearance sheet for edge-to-edge
   immersive reading, and a stored choice is never rewritten. */
export const DEFAULT_MUSHAF_FIT: MushafFitId = "auto";

export function loadMushafFit(): MushafFitId {
  try {
    const raw = localStorage.getItem(FIT_KEY);
    if (!raw) return DEFAULT_MUSHAF_FIT;
    const id = JSON.parse(raw) as MushafFitId;
    return MUSHAF_FITS.includes(id) ? id : DEFAULT_MUSHAF_FIT;
  } catch {
    return DEFAULT_MUSHAF_FIT;
  }
}

export function saveMushafFit(id: MushafFitId): void {
  try {
    localStorage.setItem(FIT_KEY, JSON.stringify(id));
  } catch {
    /* ignore */
  }
}
/* ── Custom mushaf colours ──────────────────────────────────────────────────
   The presets cover the usual tastes; these let a reader pick the exact three
   colours they want — the page, the ink, and the accent that the ayah band and
   the bars are drawn in. They are stored apart from the preset id, so turning
   a custom palette off returns to whichever preset was last chosen. */

export interface MushafCustom {
  /** Page paper. */
  paper: string;
  /** Printed text. */
  ink: string;
  /** Accent: the ayah highlight band, the bars and the page-number ring. */
  accent: string;
}

export const CUSTOM_KEY = "ward:v2:mushaf:custom";

export const DEFAULT_CUSTOM: MushafCustom = { paper: "#f7f0dc", ink: "#463a20", accent: "#a4834a" };

const HEX = /^#[0-9a-f]{6}$/i;

function cleanHex(v: unknown, fallback: string): string {
  return typeof v === "string" && HEX.test(v) ? v.toLowerCase() : fallback;
}

export function loadMushafCustom(): MushafCustom | null {
  try {
    const raw = localStorage.getItem(CUSTOM_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<MushafCustom>;
    if (!p || typeof p !== "object") return null;
    return {
      paper: cleanHex(p.paper, DEFAULT_CUSTOM.paper),
      ink: cleanHex(p.ink, DEFAULT_CUSTOM.ink),
      accent: cleanHex(p.accent, DEFAULT_CUSTOM.accent),
    };
  } catch {
    return null;
  }
}

export function saveMushafCustom(c: MushafCustom | null): void {
  try {
    if (!c) localStorage.removeItem(CUSTOM_KEY);
    else localStorage.setItem(CUSTOM_KEY, JSON.stringify(c));
  } catch {
    /* ignore */
  }
}

/** 0 (black) .. 1 (white). */
export function luminance(hex: string): number {
  const h = cleanHex(hex, "#ffffff").slice(1);
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function mix(hex: string, other: string, amount: number): string {
  const a = cleanHex(hex, "#ffffff").slice(1);
  const b = cleanHex(other, "#000000").slice(1);
  const ch = (i: number) =>
    Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - amount) + parseInt(b.slice(i, i + 2), 16) * amount)
      .toString(16)
      .padStart(2, "0");
  return `#${ch(0)}${ch(2)}${ch(4)}`;
}

/**
 * The custom palette as the reader's own CSS variables. Everything the page and
 * its bars are built from is derived here, so a custom palette behaves exactly
 * like a preset — including the dark-page image inversion, which is decided by
 * the paper's luminance rather than by a named theme.
 */
export function customVars(c: MushafCustom): Record<string, string> {
  const dark = luminance(c.paper) < 0.35;
  const accentStrong = dark ? mix(c.accent, "#ffffff", 0.35) : mix(c.accent, "#000000", 0.25);
  return {
    "--mpaper-top": mix(c.paper, "#ffffff", 0.04),
    "--mpaper-bot": mix(c.paper, "#000000", 0.05),
    "--mvignette": dark ? "transparent" : `${mix(c.ink, c.paper, 0.75)}2e`,
    "--mink": c.ink,
    "--mmuted": `${c.ink}99`,
    "--mgold": c.accent,
    "--mgold-strong": accentStrong,
    "--mbar": dark ? "#0a0a0adb" : "#1e1a0ed1",
    "--mbar-border": `${c.accent}55`,
    "--mbar-ink": dark ? "#f7ecd0" : "#f7ecd0",
    "--mbar-muted": "#f7ecd09e",
    "--mbtn": dark ? "#ffffff17" : "#ffffff17",
    "--mbtn-border": dark ? "#ffffff29" : "#ffffff24",
    "--mimg-filter": dark ? "invert(.95) hue-rotate(180deg) saturate(.7) brightness(1.06)" : "none",
    "color-scheme": dark ? "dark" : "light",
  } as Record<string, string>;
}
