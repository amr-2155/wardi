/* Reading type for the adhkar recite screen (Amr, 29 Dec 2026): one step
   smaller, one step larger, and a choice of face. Both choices are remembered
   between sessions, so a reader who needs bigger type sets it once.

   Every face below already ships inside the app and each one carries its OFL
   licence file beside it in src/app/fonts, so the controls add no weight to the
   APK and nothing is downloaded at runtime:

   - Amiri Quran (amirifont.org, OFL) — the mushaf face the dhikr uses today;
   - Amiri (aliftype, OFL) — the same family's book weight, lighter on screen;
   - Scheherazade New (SIL, OFL) — the largest, airiest Naskh of the set;
   - Noto Naskh Arabic (Google, OFL) — the neutral Naskh workhorse;
   - Lateef (SIL, OFL) — the soft Naskh Amr picked for the header;
   - Cairo (Google, OFL) — the app's own UI face;
   - Tajawal (Google, OFL) — a compact geometric sans;
   - Almarai (Google, OFL) — a humanist sans with wide counters;
   - Noto Kufi Arabic (Google, OFL) — a Kufi-flavoured sans.

   Nine faces, all OFL, all bundled: the five added ones are Arabic subsets at
   9–79 KB each (211 KB in total), so the list costs nothing at runtime. */

const KEY = "ward:v2:adhkar-type:v1";

export type AdhkarFontId =
  | "quran"
  | "amiri"
  | "scheherazade"
  | "notonaskh"
  | "lateef"
  | "cairo"
  | "tajawal"
  | "almarai"
  | "notokufi"
  | "notosans"
  | "plexsans"
  | "readex"
  | "rubik"
  | "alexandria"
  | "elmessiri"
  | "harmattan"
  | "markazi"
  | "mada"
  | "vazirmatn"
  | "kufam";

export type AdhkarType = { scale: number; font: AdhkarFontId };

/* 0.85x … 1.45x of the frozen 2rem body size — 27.2px to 46.4px. The floor is
   where the tashkeel of a Naskh face stops resolving on a phone; the ceiling is
   where a line holds so few words that reading loses its rhythm. The card can
   never break at either end: the fit engine still scales a long dhikr down to
   the frame, so a bigger step means a bigger *short* dhikr, never a clipped
   long one. */
export const DHIKR_SCALES = [0.85, 1, 1.15, 1.3, 1.45];

export const DHIKR_FONTS: {
  id: AdhkarFontId;
  cssVar: string;
  labelKey: string;
  /* The family list the CSS var is set to. The quoted names are the fallbacks
     the browser uses before the bundled file paints. */
  stack: string;
}[] = [
  {
    id: "quran",
    cssVar: "--font-quran-var",
    labelKey: "adhkar.font.quran",
    stack: 'var(--font-quran-var), "Amiri Quran", serif',
  },
  {
    id: "amiri",
    cssVar: "--font-amiri-var",
    labelKey: "adhkar.font.amiri",
    stack: 'var(--font-amiri-var), "Amiri", serif',
  },
  {
    id: "scheherazade",
    cssVar: "--font-scheherazade-var",
    labelKey: "adhkar.font.scheherazade",
    stack: 'var(--font-scheherazade-var), "Scheherazade New", serif',
  },
  {
    id: "notonaskh",
    cssVar: "--font-notonaskh-var",
    labelKey: "adhkar.font.notonaskh",
    stack: 'var(--font-notonaskh-var), "Noto Naskh Arabic", serif',
  },
  {
    id: "lateef",
    cssVar: "--font-ruqaa-var",
    labelKey: "adhkar.font.lateef",
    stack: 'var(--font-ruqaa-var), "Lateef", serif',
  },
  {
    id: "cairo",
    cssVar: "--font-cairo",
    labelKey: "adhkar.font.cairo",
    stack: 'var(--font-cairo), "Cairo", sans-serif',
  },
  {
    id: "tajawal",
    cssVar: "--font-tajawal-var",
    labelKey: "adhkar.font.tajawal",
    stack: 'var(--font-tajawal-var), "Tajawal", sans-serif',
  },
  {
    id: "almarai",
    cssVar: "--font-almarai-var",
    labelKey: "adhkar.font.almarai",
    stack: 'var(--font-almarai-var), "Almarai", sans-serif',
  },
  {
    id: "notokufi",
    cssVar: "--font-notokufi-var",
    labelKey: "adhkar.font.notokufi",
    stack: 'var(--font-notokufi-var), "Noto Kufi Arabic", sans-serif',
  },
  {
    id: "notosans",
    cssVar: "--font-notosans-var",
    labelKey: "adhkar.font.notosans",
    stack: 'var(--font-notosans-var), "Noto Sans Arabic", sans-serif',
  },
  {
    id: "plexsans",
    cssVar: "--font-plexsans-var",
    labelKey: "adhkar.font.plexsans",
    stack: 'var(--font-plexsans-var), "IBM Plex Sans Arabic", sans-serif',
  },
  {
    id: "readex",
    cssVar: "--font-readex-var",
    labelKey: "adhkar.font.readex",
    stack: 'var(--font-readex-var), "Readex Pro", sans-serif',
  },
  {
    id: "rubik",
    cssVar: "--font-rubik-var",
    labelKey: "adhkar.font.rubik",
    stack: 'var(--font-rubik-var), "Rubik", sans-serif',
  },
  {
    id: "alexandria",
    cssVar: "--font-alexandria-var",
    labelKey: "adhkar.font.alexandria",
    stack: 'var(--font-alexandria-var), "Alexandria", sans-serif',
  },
  {
    id: "elmessiri",
    cssVar: "--font-elmessiri-var",
    labelKey: "adhkar.font.elmessiri",
    stack: 'var(--font-elmessiri-var), "El Messiri", serif',
  },
  {
    id: "harmattan",
    cssVar: "--font-harmattan-var",
    labelKey: "adhkar.font.harmattan",
    stack: 'var(--font-harmattan-var), "Harmattan", sans-serif',
  },
  {
    id: "markazi",
    cssVar: "--font-markazi-var",
    labelKey: "adhkar.font.markazi",
    stack: 'var(--font-markazi-var), "Markazi Text", serif',
  },
  {
    id: "mada",
    cssVar: "--font-mada-var",
    labelKey: "adhkar.font.mada",
    stack: 'var(--font-mada-var), "Mada", sans-serif',
  },
  {
    id: "vazirmatn",
    cssVar: "--font-vazirmatn-var",
    labelKey: "adhkar.font.vazirmatn",
    stack: 'var(--font-vazirmatn-var), "Vazirmatn", sans-serif',
  },
  {
    id: "kufam",
    cssVar: "--font-kufam-var",
    labelKey: "adhkar.font.kufam",
    stack: 'var(--font-kufam-var), "Kufam", sans-serif',
  },
];

/* 1x and Amiri Quran are the frozen look, so a reader who never opens the
   controls sees exactly the type the app shipped with. */
const DEFAULTS: AdhkarType = { scale: 1, font: "quran" };

export function isDefaultAdhkarType(prefs: AdhkarType): boolean {
  return prefs.scale === DEFAULTS.scale && prefs.font === DEFAULTS.font;
}

export function fontStack(font: AdhkarFontId): string {
  return (DHIKR_FONTS.find((f) => f.id === font) ?? DHIKR_FONTS[0]).stack;
}

export function loadAdhkarType(): AdhkarType {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<AdhkarType>;
    /* An unknown scale or face falls back to the default rather than to an
       arbitrary value: a stored step the UI no longer offers must not leave the
       card at a size the buttons cannot reach again. */
    const scale = DHIKR_SCALES.includes(Number(parsed.scale))
      ? Number(parsed.scale)
      : DEFAULTS.scale;
    const font = DHIKR_FONTS.some((f) => f.id === parsed.font)
      ? (parsed.font as AdhkarFontId)
      : DEFAULTS.font;
    return { scale, font };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveAdhkarType(prefs: AdhkarType): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* Private-mode storage can throw; the choice simply won't persist. */
  }
}

/** The next step up or down, clamped at the ends of the scale. */
export function stepScale(scale: number, delta: 1 | -1): number {
  const i = DHIKR_SCALES.indexOf(scale);
  const at = i === -1 ? DHIKR_SCALES.indexOf(DEFAULTS.scale) : i;
  return DHIKR_SCALES[Math.min(DHIKR_SCALES.length - 1, Math.max(0, at + delta))];
}

/** The next face in the list, wrapping around. */
export function cycleFont(font: AdhkarFontId): AdhkarFontId {
  const i = DHIKR_FONTS.findIndex((f) => f.id === font);
  return DHIKR_FONTS[(i + 1) % DHIKR_FONTS.length].id;
}
