"use client";

import {
  ArrowLeft,
  BookMarked,
  BookOpen,
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Flag,
  Gauge,
  Headphones,
  Library,
  List,
  LocateFixed,
  Palette,
  Pause,
  Play,
  RotateCw,
  ScrollText,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Type,
  X,
  PlayCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import Image from "next/image";
import { useDialogA11y } from "@/hooks/useDialogA11y";
import { useLocale } from "@/lib/locale";
import type { QuranData } from "@/hooks/useQuran";
import type { WardData } from "@/hooks/useWardData";
import { pageAyahs, pageDwellFactor, pageInfo, toArabicIndic } from "@/lib/quran/mushaf";
import { ayahAt, loadAyahMap, peekAyahMap, rectsFor } from "@/lib/quran/ayahHit";
import { HIGHLIGHT_FILL, HIGHLIGHT_RADIUS_PX, bandOpacity, bandPx } from "@/lib/quran/highlightStyle";
import { AyahActionsSheet } from "@/components/views/AyahActionsSheet";
import {
  isDarkMushafTheme,
  resolveMushafTheme,
  saveMushafTheme,
  MUSHAF_THEMES,
  type MushafThemeId,
} from "@/lib/quran/readerTheme";
import { getGlobalId, resolveAyah } from "@/lib/quran/validate";
import { SurahVideoSheet } from "@/components/SurahVideoSheet";
import { videoForSurah } from "@/data/surahVideos";
import { getGlobalIdOfRef } from "@/lib/quran/search";
import { makeNormalizedIndex } from "@/lib/quran/normalize";
import { highlightSegments } from "@/lib/quran/highlight";
import { refFromGlobalId } from "@/lib/quran/progress";
import {
  loadLastPage,
  loadSession,
  defaultSession,
  saveLastPage,
  saveSession,
  loadQuranSession,
  saveQuranSession,
  resolveQuranResumePage,
  saveQuranResumePage,
  sanitizeBookmarks,
  recordWardPage,
  recordedPagesOf,
  wardIsComplete,
  wardReachedCount,
  type MushafSession,
  type MushafSource,
} from "@/lib/quran/mushafSession";
import { useAudioPlayer } from "@/components/providers/AudioProvider";
import { ReciterSheet } from "@/components/audio/ReciterSheet";
import { ProgressRing } from "@/components/ProgressRing";
import { TadabburSheet } from "@/components/TadabburSheet";
import pageBoxes from "@/data/mushafPageBoxes.json";
import { PageAyahsSheet } from "@/components/views/PageAyahsSheet";
import type { ReaderMode } from "@/components/SegmentedControl";
import {
  loadMushafFit,
  saveMushafFit,
  MUSHAF_FITS,
  type MushafFitId,
} from "@/lib/quran/readerTheme";
import { GLYPH_BOXES } from "@/lib/quran/glyphBoxes";
import { setImmersive } from "@/lib/immersive";

/* Page scans are 1024×1656 px with transparent margins baked in. We measure the
   actual glyph bounding box per page once (cached) and crop the empty margins so
   the verse block — not the paper — fills the screen. */
const PAGE_W = 1024;
const PAGE_H = 1656;
const GLYPH_KEY = "ward:v2:mushaf:glyph-box-v3";

type GlyphBox = { l: number; t: number; r: number; b: number };

/* Radical fix: per-page boxes measured ONCE offline (scripts/build-glyph-boxes.mjs)
   with an adaptive paper-tone threshold. Exact ink bounds for all 604 pages —
   no runtime canvas cost, no fragile guards, maximal width-fill, zero clipping. */
function precomputedGlyph(page: number): GlyphBox | null {
  const b = GLYPH_BOXES[page];
  if (!b) return null;
  const PAD = 4;
  return {
    l: Math.max(0, b[0] - PAD),
    t: Math.max(0, b[1] - PAD),
    r: Math.min(PAGE_W - 1, b[2] + PAD),
    b: Math.min(PAGE_H - 1, b[3] + PAD),
  };
}

function loadGlyphCache(): Map<number, GlyphBox> {
  const m = new Map<number, GlyphBox>();
  try {
    const raw = localStorage.getItem(GLYPH_KEY);
    if (!raw) return m;
    const obj = JSON.parse(raw) as Record<string, [number, number, number, number]>;
    for (const k of Object.keys(obj)) {
      const v = obj[k];
      m.set(Number(k), { l: v[0], t: v[1], r: v[2], b: v[3] });
    }
  } catch {
    /* ignore */
  }
  return m;
}

function persistGlyphCache(map: Map<number, GlyphBox>): void {
  try {
    const obj: Record<string, [number, number, number, number]> = {};
    map.forEach((box, k) => {
      obj[String(k)] = [box.l, box.t, box.r, box.b];
    });
    localStorage.setItem(GLYPH_KEY, JSON.stringify(obj));
  } catch {
    /* ignore */
  }
}

function measureGlyphBox(origin: HTMLImageElement | HTMLCanvasElement): GlyphBox | null {
  try {
    const c = document.createElement("canvas");
    c.width = PAGE_W;
    c.height = PAGE_H;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(origin, 0, 0, PAGE_W, PAGE_H);
    const d = ctx.getImageData(0, 0, PAGE_W, PAGE_H).data;
    // Border tone (paper margin color): median of edge samples. Works for
    // opaque scans (alpha test alone would never crop those) as well as
    // transparent-margin exports.
    const edge: number[] = [];
    const STEP = 8;
    for (let x = 0; x < PAGE_W; x += STEP) {
      edge.push(x, x + (PAGE_H - 1) * PAGE_W);
    }
    for (let y = 0; y < PAGE_H; y += STEP) {
      edge.push(y * PAGE_W, y * PAGE_W + (PAGE_W - 1));
    }
    const rs: number[] = [];
    const gs: number[] = [];
    const bs: number[] = [];
    for (const i of edge) {
      if (d[i * 4 + 3] > 32) {
        rs.push(d[i * 4]);
        gs.push(d[i * 4 + 1]);
        bs.push(d[i * 4 + 2]);
      }
    }
    if (rs.length === 0) {
      // Fully transparent edges: fall back to a pure-alpha bounding box.
      let l = PAGE_W;
      let t = PAGE_H;
      let r = 0;
      let b = 0;
      for (let y = 0; y < PAGE_H; y += 2) {
        for (let x = 0; x < PAGE_W; x += 2) {
          if (d[(y * PAGE_W + x) * 4 + 3] > 32) {
            if (x < l) l = x;
            if (x > r) r = x;
            if (y < t) t = y;
            if (y > b) b = y;
          }
        }
      }
      if (l >= r || t >= b) return null;
      return { l, t, r, b };
    }
    const med = (a: number[]) => {
      const s = [...a].sort((x, y) => x - y);
      return s[Math.floor(s.length / 2)];
    };
    const br = med(rs);
    const bg = med(gs);
    const bb = med(bs);
    // A pixel counts as content when it is transparent OR clearly differs
    // from the paper tone (ink, frames, ornaments, surah headers).
    const TOL = 26;
    const isContent = (i: number) => {
      if (d[i * 4 + 3] <= 32) return false;
      const dr = Math.abs(d[i * 4] - br);
      const dg = Math.abs(d[i * 4 + 1] - bg);
      const db = Math.abs(d[i * 4 + 2] - bb);
      return Math.max(dr, dg, db) > TOL;
    };
    // A row/column counts as content when enough of it differs (robust to
    // specks, page numbers and isolated ornaments near the edges).
    const rowHits = (y: number) => {
      let n = 0;
      for (let x = 0; x < PAGE_W; x += 4) if (isContent(y * PAGE_W + x)) n++;
      return n;
    };
    const colHits = (x: number) => {
      let n = 0;
      for (let y = 0; y < PAGE_H; y += 4) if (isContent(y * PAGE_W + x)) n++;
      return n;
    };
    const ROW_MIN = Math.max(2, Math.floor(PAGE_W / 4 / 90));
    const COL_MIN = Math.max(2, Math.floor(PAGE_H / 4 / 90));
    let t = 0;
    while (t < PAGE_H && rowHits(t) < ROW_MIN) t += 2;
    let b = PAGE_H - 1;
    while (b > t && rowHits(b) < ROW_MIN) b -= 2;
    let l = 0;
    while (l < PAGE_W && colHits(l) < COL_MIN) l += 2;
    let r = PAGE_W - 1;
    while (r > l && colHits(r) < COL_MIN) r -= 2;
    if (l >= r || t >= b) return null;
    // Conservative: never crop away more than ~half the page (protects
    // sparse pages and keeps every ayah number + frame intact).
    if ((r - l) * (b - t) < PAGE_W * PAGE_H * 0.38) return null;
    // Small breathing room so frames/numbers never touch the screen edge.
    const PAD = 4;
    return {
      l: Math.max(0, l - PAD),
      t: Math.max(0, t - PAD),
      r: Math.min(PAGE_W - 1, r + PAD),
      b: Math.min(PAGE_H - 1, b + PAD),
    };
  } catch {
    return null;
  }
}

/* Paper halo kept around the glyph ink (page-image pixels), and the gap between
   the gold frame and the ink: 2 mm (12.6 px at 6.3 px per mm). An Android WebView CSS pixel is 1/160 inch
   (6.3 px per mm), so 2 mm is 12.6 px, the same on all four sides. */
const GLYPH_HALO_X = 6;
const GLYPH_HALO_Y = 5;
const FRAME_GAP_PX = 10.6;

function fitGlyph(
  area: { w: number; h: number },
  mode: MushafFitId,
  box: GlyphBox | null,
  frameGap = 14,
): { w: number; h: number; placeLeft: number; placeTop: number; imgW: number; imgH: number } {
  /* "page" measures the printed page itself, not the glyph block, so the sheet
     — including its frame and margins — is shown whole and never cropped. */
  const whole = mode === "page" || !box;
  /* The glyph box is a TIGHT ink bounding box: fitting it exactly sliced the
     outer letters against the screen edges (and the drawn gold frame) on full
     pages like Baqarah 3. A small paper halo around the ink keeps every glyph
     whole, and the non-fill modes also keep the ink inside the gold frame
     (inset 10px) with a little air around it. "full" stays edge-to-edge — its
     documented trade — and the halo alone protects its glyphs. */
  const HALO_X = GLYPH_HALO_X;
  const HALO_Y = GLYPH_HALO_Y;
  const l = whole ? 0 : Math.max(0, box.l - HALO_X);
  const r = whole ? PAGE_W : Math.min(PAGE_W, box.r + HALO_X);
  const tp = whole ? 0 : Math.max(0, box.t - HALO_Y);
  const bt = whole ? PAGE_H : Math.min(PAGE_H, box.b + HALO_Y);
  const cw = r - l;
  const ch = bt - tp;
  const offX = l;
  const offY = tp;
  const inset = whole || mode === "full" ? 0 : frameGap;
  const ratio = cw / ch;
  const aw = Math.max(1, area.w - inset * 2);
  const ah = Math.max(1, area.h - inset * 2);
  let bw = Math.min(aw, ah * ratio);
  let bh = bw / ratio;
  if (mode === "full") {
    // Full-bleed crop: the page fills the whole stage edge-to-edge (like the
    // Tarteel reader). Slightly crops the text margins — that's the trade of
    // a filled screen; choose "width"/"cozy" to keep every glyph visible.
    const s = Math.max(aw / cw, ah / ch);
    bw = cw * s;
    bh = ch * s;
  } else if (mode === "width") {
    bw = aw;
    bh = bw / ratio;
    if (bh > ah) {
      bh = ah;
      bw = bh * ratio;
    }
  } else if (mode === "cozy") {
    bw *= 0.98;
    bh *= 0.98;
  }
  /* Round 46 (Amr, 2026-12-23: "the paper does not fill the screen"): the 94%
     width cap is gone. The band already keeps the ink clear of both edges, so
     capping the width only bought a gutter — the page now takes the whole
     width of the band it is given. */
  bw = Math.max(1, Math.floor(bw));
  bh = Math.max(1, Math.floor(bh));
  const s = bw / cw;
  return {
    w: bw,
    h: bh,
    placeLeft: (bw - cw * s) / 2 - offX * s,
    placeTop: (bh - ch * s) / 2 - offY * s,
    imgW: Math.floor(PAGE_W * s),
    imgH: Math.floor(PAGE_H * s),
  };
}

/* Accent color is a CSS custom property so every surface follows the theme. */
const GOLD = "var(--mgold)";
const SWIPE_THRESHOLD = 60;
const DOUBLE_TAP_MS = 300;
const LONG_PRESS_MS = 550;
const ADVANCE_MS = 520;
const MAX_ZOOM = 3.5;
const ZERO = { scale: 1, tx: 0, ty: 0 };
const PILL_SHOW_MS = 1500;
/* The tools are overlays, so the reader starts with the page alone; once a tap
   reveals them they fade out again after five idle seconds. */
const CHROME_HIDE_MS = 5000;
/* Movement at or below this distance counts as a tap, not a scroll. */
const TAP_SLOP_PX = 12;

/* Auto-scroll engine: one page turn per interval, divided by the speed
   multiplier (1 → normal, below 1 → slower). */
const AUTO_SCROLL_BASE_MS = 6000;
/* Exactly five numbered speeds (1 slowest → 5 fastest). Level 1 is the
   default: the page glides at roughly one screen every half minute, slow
   enough to read along without touching the screen. Levels 2-5 keep the four
   values sessions already store, so a saved speed still means what it meant. */
const AUTO_SPEEDS = [
  { level: 1, value: 0.025 },
  { level: 2, value: 0.0375 },
  { level: 3, value: 0.06 },
  { level: 4, value: 0.1 },
  { level: 5, value: 0.18 },
] as const;

const MIN_SCROLL_SPEED = AUTO_SPEEDS[0].value;
const DEFAULT_SCROLL_SPEED = AUTO_SPEEDS[1].value;

/* The speed a session starts with. Level 1 is also the value the old default
   carried, so a session saved before the five speeds simply opens at the
   slowest one instead of landing between two levels. */
function initialScrollSpeed(stored: unknown): number {
  const saved = Number.isFinite(stored as number)
    ? (stored as number)
    : DEFAULT_SCROLL_SPEED;
  /* Older sessions stored speeds from a faster scale: snap to the nearest level. */
  let best: number = AUTO_SPEEDS[0].value;
  for (const { value } of AUTO_SPEEDS) {
    if (Math.abs(value - saved) < Math.abs(best - saved)) best = value;
  }
  return best;
}

/* Reading size, smallest → largest. These are the persisted page-fit modes and
   every one keeps the scan's aspect ratio; "full" is the only mode that trims
   the sheet's outer margin, so it is labelled as a fill mode, not a zoom. */
const SIZE_ORDER: MushafFitId[] = ["cozy", "page", "width", "auto", "full"];

/* Guided reading flow: while zoomed in, each press glides the page down by
   ~30% of the stage height; reaching the bottom advances to the next page
   while reading size is kept. In the fit view the arrows walk continuously. */

/* Gradual walking: the descend button rolls the mushaf page-by-page at the
   reading speed. A full page takes this many seconds at speed 1, and the
   level scales it (level 1 → about half a minute per page). */
const WALK_PAGE_SECONDS_AT_MAX = 4.5; /* 4.5 s per page at speed 1: level 1 ≈ 180 s, default level 2 ≈ 120 s */

/* Continuous scroll: the printed pages stack one under another and the reader
   scrolls through them instead of flipping. The container is sized for the
   whole ward (so the scrollbar is honest) but only this many pages either side
   of the visible one are ever mounted. */
const SCROLL_KEEP_BEFORE = 2;
const SCROLL_KEEP_AFTER = 3;
/* The page scans are 1280x2071. Only the blank paper above the first line and
   below the last one is dropped when the pages are stacked; nothing inside the
   ink is ever cropped and the image is never stretched. */
const MUSHAF_IMG_W = 1280;
const MUSHAF_IMG_H = 2071;
/* The breathing space between the last line of one page and the first line of
   the next, in screen pixels (Amr, 2026-12-19: close together, but the eye must
   still tell the pages apart). */
const SCROLL_GAP_PX = 10;

type TouchPoint = { clientX: number; clientY: number };

/* Module scope (not per-render): stable identity for gesture callbacks. */
function touchDist(a: TouchPoint, b: TouchPoint): number {
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}

function clampValue(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function clampPage(p: number, from: number, to: number): number {
  return clampValue(p, from, to);
}

/* Confirmed pages in this ward (0..total). Completion is derived from this set,
   never from the page the reader happens to be on: opening page 1 is 0/25, and
   merely reaching the last page does not finish the ward. */
function wardReachedOf(s: MushafSession, start: number, end: number): number {
  return wardReachedCount({ ...s, startPage: start, endPage: end });
}

function tryVibrate(ms: number): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // ignore
  }
}

function formatDateTime(iso: string, lang: "ar" | "en"): string {
  try {
    return new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-US", {
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return "";
  }
}

type ViewState = { scale: number; tx: number; ty: number };

/* One circular tool in the floating reader menu. Static component so each
   button's onClick stays lexically attached to its own <button> and the refs
   rule can verify the handler boundary (a render-built array defeated it). */
function ToolRow({
  icon,
  label,
  onClick,
  active = false,
  disabled = false,
  ariaLabel,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  /* Amr, 1.4.0: the tools panel lists its actions as full-width rectangular
     rows with clear bold labels — the round icon grid is gone, and every
     action that already lives in the top or bottom strip was removed from
     here instead of duplicated. */
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel ?? label}
      aria-pressed={active || undefined}
      aria-disabled={disabled || undefined}
      data-active={active || undefined}
      className={`flex w-full items-center gap-2.5 rounded-[10px] px-3 py-2 text-start transition active:scale-[0.98] ${
        disabled ? "pointer-events-none opacity-35" : ""
      }`}
      style={{
        color: "var(--mink)",
        background: active
          ? "color-mix(in oklab, var(--mgold) 26%, var(--mpaper-top))"
          : "color-mix(in oklab, var(--mpaper-top) 88%, white)",
        border: "1px solid color-mix(in oklab, var(--mgold) 32%, transparent)",
        boxShadow:
          "0 6px 14px -12px color-mix(in oklab, var(--mink) 50%, transparent)",
      }}
    >
      <span className="flex h-5 w-5 shrink-0 items-center justify-center">
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate text-[12px] font-bold">
        {label}
      </span>
    </button>
  );
}

/* The round play icon on the listen button (1.5.13, Amr: the same glow as his
   reference orb). A full-colour disc with a radial gradient (lighter in the
   middle) and a wide, even, bright halo that fades out around it. The colour is
   the theme's own gold, lifted to a vivid amber so the halo reads on every
   paper. The triangle is white, as in his reference. */
function PlayOrb({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      aria-hidden
      style={{
        overflow: "visible",
        ["--orb" as string]: "var(--mgold)",
        filter: "drop-shadow(0 0 5px color-mix(in srgb, var(--orb) 45%, transparent))",
      }}
    >
      <defs>
        <radialGradient id="wardi-disc" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="color-mix(in srgb, var(--orb) 75%, #fff)" />
          <stop offset="0.75" stopColor="var(--orb)" />
          <stop offset="1" stopColor="color-mix(in srgb, var(--orb) 92%, #000)" />
        </radialGradient>
      </defs>
      <circle cx="24" cy="24" r="22" fill="url(#wardi-disc)" />
      <path d="M19 14.5v19l16-9.5z" fill="#fff" />
    </svg>
  );
}

/* One icon-only control in the reading dock. Same circular paper language as
   ToolCircle, but without a caption: the dock is a quiet transport row at the
   foot of the page, so it stays shallow enough not to eat the sheet. `primary`
   paints the one gold action (recitation). */
function DockButton({
  icon,
  label,
  short,
  onClick,
  active = false,
  disabled = false,
  primary = false,
  toolsTrigger = false,
  expanded,
  finish = false,
  marker = false,
  grow = false,
}: {
  icon: ReactNode;
  label: string;
  /** Visible label under the icon: set on the rectangular dock buttons so
      each action reads in words, not only in glyphs (Amr, 1.3.5). */
  short?: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  primary?: boolean;
  /** Marks the button that opens the tools panel, for tests and QA hooks. */
  toolsTrigger?: boolean;
  /** Set on the tools trigger so the panel's state is announced. */
  expanded?: boolean;
  /** The finish-page check: gold ink and ring so it reads as the commit action. */
  finish?: boolean;
  /** The small bookmark toggle in the progress row (round 28). */
  marker?: boolean;
  /** Take an equal share of the dock row instead of its natural width, so the
      four controls read as one balanced bar. */
  grow?: boolean;
}) {
  /* The finish check lights up when pressed (Amr, 1.5.21). The glow colour is
     the theme's own gold, so it suits every page colour. */
  const [lit, setLit] = useState(false);
  const litTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (litTimer.current) clearTimeout(litTimer.current);
    },
    [],
  );
  return (
    <button
      type="button"
      onClick={() => {
        if (finish) {
          setLit(true);
          if (litTimer.current) clearTimeout(litTimer.current);
          litTimer.current = setTimeout(() => setLit(false), 900);
        }
        onClick();
      }}
      disabled={disabled}
      aria-label={label}
      data-lit={lit || undefined}
      data-finish={finish || undefined}
      data-marker={marker || undefined}
      aria-expanded={expanded}
      aria-pressed={active || undefined}
      aria-disabled={disabled || undefined}
      data-active={active || undefined}
      data-primary={primary || undefined}
      data-tools-fab={toolsTrigger || undefined}
      className={`mushaf-dock-btn flex items-center justify-center transition active:scale-95 ${
        grow ? "flex-1" : "shrink-0"
      } ${short ? "flex-col gap-1 rounded-[9px] py-1.5" : "h-10 w-10 rounded-full"} ${
        disabled ? "pointer-events-none opacity-35" : ""
      }`}
      style={
        primary
          ? {
              color: "var(--mpaper-top)",
              background: "var(--mgold)",
              border: "1px solid color-mix(in oklab, var(--mgold-strong) 72%, transparent)",
              boxShadow: "0 10px 22px -12px color-mix(in oklab, var(--mgold) 80%, transparent)",
            }
          : marker
            ? {
                color: "var(--mgold)",
                background: active
                  ? "color-mix(in oklab, var(--mgold) 24%, var(--mpaper-top))"
                  : "color-mix(in oklab, var(--mpaper-top) 88%, white)",
                border: "1.5px solid var(--mgold)",
              }
          : finish
            ? {
                color: "var(--mgold)",
                background: "color-mix(in oklab, var(--mgold) 16%, var(--mpaper-top))",
                border: "1.5px solid var(--mgold)",
                boxShadow: "0 8px 18px -12px color-mix(in oklab, var(--mgold) 70%, transparent)",
              }
          : {
              color: "var(--mink)",
              background: active
                ? "color-mix(in oklab, var(--mgold) 22%, var(--mpaper-top))"
                : "color-mix(in oklab, var(--mpaper-top) 88%, white)",
              border: "1px solid color-mix(in oklab, var(--mgold) 34%, transparent)",
              boxShadow: "0 6px 14px -12px color-mix(in oklab, var(--mink) 50%, transparent)",
            }
      }
    >
      {icon}
      {short ? (
        <span className="text-[9.5px] font-bold leading-none">{short}</span>
      ) : null}
    </button>
  );
}

const RECENT_SEARCHES_KEY = "ward:v2:mushaf:recent-searches";


type FanAction = {
  key: string;
  label: string;
  icon: ReactNode;
  dx: number;
  dy: number;
  onPick: () => void;
};

/**
 * The surah's real actions, fanned out over the index: the same things the row
 * can do, but visible instead of hidden behind a tap.
 */
function SurahActionFan({
  name,
  actions,
  onClose,
}: {
  name: string;
  actions: FanAction[];
  onClose: () => void;
}) {
  return (
    <div
      className="absolute inset-0 z-20 flex items-end justify-center rounded-t-3xl bg-black/30 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div className="relative mb-6 w-full px-6 text-center" onClick={(e) => e.stopPropagation()}>
        <p className="mb-8 inline-block rounded-full bg-surface px-3.5 py-1.5 font-quran text-sm font-black text-ink shadow-[0_10px_30px_-14px_rgba(0,0,0,0.5)]">
          {name}
        </p>
        <div className="relative mx-auto h-24 w-64">
          {actions.map((action) => (
            <button
              key={action.key}
              type="button"
              onClick={action.onPick}
              aria-label={action.label}
              className="absolute left-1/2 top-1/2 flex h-14 w-14 flex-col items-center justify-center gap-0.5 rounded-full border border-gold/45 bg-surface text-gold-strong shadow-[0_16px_34px_-16px_rgba(0,0,0,0.6)] transition active:scale-95"
              style={{
                transform: `translate(calc(-50% + ${action.dx}px), calc(-50% + ${action.dy}px))`,
              }}
            >
              {action.icon}
              <span className="text-[9px] font-black leading-none text-ink">{action.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function MushafReaderView({
  data,
  quran,
  onBack,
  onGoReflection,
  onReview,
  onOpenAyah,
  sessionSeed,
  initialMode = "ward",
  initialPage = null,
  initialAyah = null,
}: {
  data: WardData;
  quran: QuranData;
  onBack: () => void;
  onGoReflection?: () => void;
  onReview?: () => void;
  /** Leave the reader for an ayah (full tafsir / reflection surface). */
  onOpenAyah?: (ayahId: string) => void;
  sessionSeed?: {
    source?: MushafSource;
    projectId?: string | null;
    projectName?: string | null;
    wirdId?: string | null;
  };
  initialMode?: ReaderMode;
  /** Open on this printed page (the memorisation plan's "open in the mushaf"). */
  initialPage?: number | null;
  /** Light this ayah when the reader opens there. */
  initialAyah?: string | null;
}) {
  const { t, locale } = useLocale();
  /* Latin digits in both languages, like every other number in the app (the
     page footer already prints `String(page)`). Arabic-Indic digits here made
     the header disagree with the footer of the same screen, and the reader
     asked for page/juz/hizb numbers in English digits. */
  const fmtN = (n: number | string) => String(n);
  /* An explicit target page (the memorisation plan's "open in the mushaf")
     starts the reader there instead of at the saved resume point. Seeded in the
     initializer rather than an effect, so the first paint is already right. */
  const [page, setPage] = useState<number | null>(() =>
    initialPage && initialPage > 0 ? clampPage(initialPage, 1, 604) : null,
  );
  const [readerMode, setReaderMode] = useState<ReaderMode>(initialMode);
  const [celebration, setCelebration] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  /* Timestamp captured when the info sheet opens: elapsed time derives from
     this state (pure) instead of calling Date.now() during render. */
  const [infoOpenedAt, setInfoOpenedAt] = useState(0);
  const [wardOpen, setWardOpen] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpValue, setJumpValue] = useState("");
  const [indexOpen, setIndexOpen] = useState(false);
  const [indexTab, setIndexTab] = useState<"surahs" | "juz">("surahs");
  const [indexQuery, setIndexQuery] = useState("");
  /* Long-pressing a surah fans its real actions out over the index instead of
     leaving the reader to guess that a tap is the only thing the row does. */
  const [surahFan, setSurahFan] = useState<{
    id: number;
    name: string;
    start: number;
    count: number;
  } | null>(null);
  const surahPressTimer = useRef<number | null>(null);
  const surahPressFired = useRef(false);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  /* The floating circular tools menu (FAB). It replaces the old bottom
     transport/guide rows: one explicit surface, opened on demand. */
  const [toolsOpen, setToolsOpen] = useState(false);
  const [textSizeOpen, setTextSizeOpen] = useState(false);
  const [tafsirOpen, setTafsirOpen] = useState(false);
  const [videoSheetOpen, setVideoSheetOpen] = useState(false);
  /* Round 31 added per-ayah tap; round 32 (Amr, 2026-12-03) moved that to the
     long-press: a single tap anywhere on the page toggles the tools bar, and
     holding a finger on an ayah opens that ayah alone. */
  const [tapAyah, setTapAyah] = useState<string | null>(null);
  /* The last ayah he touched on this page. Its highlight stays after the sheet
     closes so the page shows where he was, and clears when the page turns. */
  const [lastAyah, setLastAyah] = useState<{ page: number; ref: string } | null>(() =>
    initialPage && initialAyah ? { page: initialPage, ref: initialAyah } : null,
  );
  /* The tap map, held in state so the highlight re-renders when it lands. */
  const [ayahMap, setAyahMap] = useState(peekAyahMap());
  /* Long-press on the page (or the tools button) opens the page's ayah list:
     the honest substitute for per-ayah tap while the pages are raster images
     without a coordinates database. */
  const [ayahsOpen, setAyahsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  /* Recent mushaf searches (max 6, newest first). Read once at mount like the
     other reader preferences; written whenever a result is opened. */
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
      const arr: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr)
        ? arr.filter((q): q is string => typeof q === "string").slice(0, 6)
        : [];
    } catch {
      return [];
    }
  });

  /* Record a query the user actually opened a result from (max 6, deduped). */
  const rememberSearch = (q: string) => {
    const query = q.trim();
    if (query.length < 2) return;
    setRecentSearches((prev) => {
      const nextArr = [query, ...prev.filter((x) => x !== query)].slice(0, 6);
      try {
        window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(nextArr));
      } catch {
        /* storage best-effort */
      }
      return nextArr;
    });
  };
  const clearRecentSearches = () => {
    setRecentSearches([]);
    try {
      window.localStorage.removeItem(RECENT_SEARCHES_KEY);
    } catch {
      /* storage best-effort */
    }
  };
  const [reciterOpen, setReciterOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  /* Resolved once on mount — the root element also carries data-mushaf-theme.
     A saved theme wins, otherwise we default to the warm yellow parchment. */
  const [mushafTheme, setMushafTheme] = useState<MushafThemeId>(() => resolveMushafTheme());
  /* Design skin (round 4 of the Quran page redesign). The same reader can be
     dressed in genuinely different directions; the value is read from ?skin=
     or a saved key on mount so a design round can be reviewed in the real app
     without shipping a settings screen for it. */
  const [skin] = useState<string>(() => {
    try {
      const q = new URLSearchParams(window.location.search).get("skin");
      const saved = window.localStorage.getItem("ward:v2:mushaf:skin");
      return (q || saved || "").trim();
    } catch {
      /* storage blocked or prerender: the default direction stays */
      return "";
    }
  });
  /* Reading fit: how the page is scaled to fill the screen (persisted). */
  const [fitMode, setFitMode] = useState<MushafFitId>(() => loadMushafFit());
  /* Measured transparent-margin crop for the current page (null = uncropped). */
  const [glyph, setGlyph] = useState<GlyphBox | null>(null);
  /* Follow-along: page auto-tracks the recited ayah while audio plays. */
  const [followAudio, setFollowAudio] = useState(true);
  const pendingPlayRef = useRef(false);
  /* Immersive-first: the tools start hidden and a tap on the page toggles
     them; five idle seconds put them away again. */
  const [chrome, setChrome] = useState(false);
  const chromeTimer = useRef<number | null>(null);
  const [doneFlash, setDoneFlash] = useState(false);
  const [, setView] = useState<ViewState>(ZERO);
  const [area, setArea] = useState<{ w: number; h: number } | null>(null);
  const [, setPill] = useState<{
    key: number;
    page: number;
    done: number;
    total: number;
    fading: boolean;
  } | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [forwardNav, setForwardNav] = useState(true);
  /* Vertical page transition used by the guided down/up buttons. */
  const [flowDir, setFlowDir] = useState<null | "down" | "up">(null);
  /* Continuous scroll (Amr, 2026-12-19: "I want the pages to run into each
     other, ayahs under ayahs"): the descend arrows open a surface where the
     printed pages stack one under another, so reading flows on instead of
     flipping page by page. walkDir keeps its old meaning as the running
     direction (1 = hands-free descent, -1 = opened upward) and is null
     whenever the reader is back on a single page. */
  const [walkDir, setWalkDir] = useState<null | 1 | -1>(null);
  const [scrollMode, setScrollMode] = useState(false);
  const [scrollAuto, setScrollAuto] = useState(false);
  /* Which pages are mounted around the visible one. */
  const [scrollWin, setScrollWin] = useState<{ first: number; last: number } | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  /* Where a touch stopped the descent, so a second tap inside the double-tap
     window can pick it up again from the same pixel at the same speed (Amr,
     31 Dec). Cleared once the surface re-opens on it. */
  const resumeScrollTop = useRef<number | null>(null);
  const walkStoppedAt = useRef<number>(0);
  const walkStoppedDir = useRef<1 | -1>(1);
  /* startWalk is defined further down the component; the double-tap handler is
     above it, so it reaches the walk through this ref instead of a binding
     that is still in its temporal dead zone when the handler is created. */
  const startWalkRef = useRef<(dir: 1 | -1) => void>(() => {});
  /* Page to land on when the surface mounts. Held in a ref, not in the effect
     deps, so a committed page or a re-measured stage never yanks the reader
     back to where the scroll started. */
  const scrollAnchor = useRef<number | null>(null);
  /* True once the surface has been positioned for this opening, so a restored
     scroll lands on the reading page and a re-render never re-anchors it. */
  const scrollAnchored = useRef(false);
  const scrollTouch = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  /* patchSession is defined below these callbacks; this handle lets them write
     the persisted mode without a forward reference. */
  const patchSessionRef = useRef<((patch: Partial<MushafSession>) => void) | null>(null);
  /* The hands-free glide's frame handle (see startAutoScroll). */
  const autoRaf = useRef(0);
  const scrollLongPress = useRef<number | null>(null);
  /* Leaves the continuous scroll; defined early because the single-page
     surface's touch handlers call it. */
  const endWalk = useCallback(() => {
    setWalkDir(null);
    setScrollMode(false);
    setScrollAuto(false);
    setScrollWin(null);
    setFlowDir(null);
    scrollAnchor.current = null;
    scrollAnchored.current = false;
    patchSessionRef.current?.({ scrollOpen: false });
    if (autoRaf.current) {
      window.cancelAnimationFrame(autoRaf.current);
      autoRaf.current = 0;
    }
  }, []);
  const [imgError, setImgError] = useState(false);
  /* The page whose scan has actually painted. A page that is still downloading
     used to be an empty sheet, which reads as the app losing the page. */
  const [imgLoadedPage, setImgLoadedPage] = useState<number | null>(null);
  const pageReady = imgLoadedPage === page;
  const [imgRetryKey, setImgRetryKey] = useState(0);

  // Mode determines the page range and which session/storage to use.
  // Quran mode: full mushaf (1..604), independent session + lastPage.
  // Ward mode: today's ward range (or a custom range from Ward Setup),
  // independent session + lastPage (legacy keys).
  const isQuranMode = readerMode === "quran";
  /* Optional user-defined ward range (from Ward Setup); wins over the daily
     range until the next fresh ward day. Quran mode always uses 1..604. */
  const [customRange, setCustomRange] = useState<{ start: number; end: number } | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupFrom, setSetupFrom] = useState("");
  const [setupTo, setSetupTo] = useState("");
  const range = useMemo(() => {
    if (!isQuranMode && customRange) return customRange;
    if (isQuranMode) {
      return { start: 1, end: quran.meta ? quran.meta.pages : 604 };
    }
    // The planned ward range. Never derive it from `todayReading.endPage`:
    // that field narrows to the pages actually read, which used to collapse the
    // ward to one page and declare it complete after the first recorded page.
    return data.wardRange;
  }, [customRange, isQuranMode, quran.meta, data.wardRange]);
  const rangeTotal = range.end - range.start + 1;
  /* The stored session as it was when the reader mounted, and whether it
     belongs to this exact ward range. Both are captured once: the landing
     decision still needs them after the session state has been re-based on the
     current range, where "the same ward reopened" and "a new ward" would
     otherwise look identical. */
  const [mountSeed] = useState(() => {
    const stored = isQuranMode ? loadQuranSession() : loadSession();
    return {
      stored,
      sameWard:
        !isQuranMode &&
        stored != null &&
        stored.startPage === range.start &&
        stored.endPage === range.end,
    };
  });
  const [session, setSession] = useState<MushafSession>(() => {
    const prev = mountSeed.stored;
    /* A new ward range (different start/end) must not inherit the previous
       ward's progress or completion — otherwise an already-finished previous
       ward makes the new one appear completed on first open. */
    const sameWard = mountSeed.sameWard;
    return defaultSession({
      ...(prev ?? {}),
      source: sessionSeed?.source ?? prev?.source ?? "standalone",
      projectId: sessionSeed?.projectId ?? prev?.projectId ?? null,
      projectName: sessionSeed?.projectName ?? prev?.projectName ?? null,
      wirdId: sessionSeed?.wirdId ?? prev?.wirdId ?? null,
      startPage: range.start,
      endPage: range.end,
      totalPages: rangeTotal,
      sessionEndTime: null,
      brightness: prev?.brightness ?? 1,
      readAgain: false,
      highestPageReached: isQuranMode
        ? clampPage(
            prev?.highestPageReached ?? prev?.lastReadPage ?? range.start,
            range.start,
            range.end,
          )
        : sameWard
          ? (prev?.highestPageReached ?? prev?.lastReadPage ?? range.start)
          : range.start,
      autoScrollEnabled: prev?.autoScrollEnabled ?? false,
      scrollSpeed: clampValue(prev?.scrollSpeed ?? DEFAULT_SCROLL_SPEED, MIN_SCROLL_SPEED, 1),
      // Quran mode keeps its own session context. Only a different ward range
      // starts with an empty confirmed set so progress cannot leak.
      recordedPages: (isQuranMode || sameWard) && prev ? recordedPagesOf(prev) : [],
      completed: isQuranMode || sameWard ? (prev?.completed ?? false) : false,
      completedPages: isQuranMode || sameWard ? (prev?.completedPages ?? 0) : 0,
      lastReadPage: isQuranMode
        ? clampPage(
            resolveQuranResumePage(range.end, prev?.lastReadPage ?? range.start),
            range.start,
            range.end,
          )
        : sameWard
          ? (prev?.lastReadPage ?? range.start)
          : range.start,
      updatedAt: prev?.updatedAt ?? new Date().toISOString(),
      bookmark: Number.isInteger(prev?.bookmark) ? (prev?.bookmark as number) : null,
      bookmarks: sanitizeBookmarks(prev?.bookmarks),
    });
  });
  const lastRangeRef = useRef<{ start: number; end: number }>({ start: range.start, end: range.end });
  const sessionRef = useRef(session);
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);
  useEffect(() => {
    if (isQuranMode) return;
    const last = lastRangeRef.current;
    if (last.start === range.start && last.end === range.end) return;
    lastRangeRef.current = { start: range.start, end: range.end };
    // Range changed: drop any inherited progress/completion.
    setSession((prev) => ({
      ...prev,
      startPage: range.start,
      endPage: range.end,
      totalPages: rangeTotal,
      lastReadPage: range.start,
      highestPageReached: range.start,
      recordedPages: [],
      completedPages: 0,
      completed: false,
      sessionEndTime: null,
      readAgain: false,
    }));
    setPage(null);
    setCelebration(false);
  }, [range.start, range.end, rangeTotal, isQuranMode]);

  useEffect(() => {
    if (isQuranMode) saveQuranSession(session);
    else saveSession(session);
  }, [session, isQuranMode]);

  const patchSession = useCallback((patch: Partial<MushafSession>) => {
    setSession((s) => {
      const n = { ...s, ...patch };
      sessionRef.current = n;
      return n;
    });
  }, []);

  /* Remember the verse he touched twice: in state so the page can light it up
     now, and in the session so the resume card reopens at that exact ayah instead
     of only its page. */
  const markAyah = useCallback(
    (target: number, ref: string) => {
      setLastAyah({ page: target, ref });
      patchSession({ lastAyah: ref, lastAyahPage: target });
    },
    [patchSession],
  );

  /* One resume target for both Continue surfaces. Quran mode reads the single
     storage authority; ward mode keeps its existing session-based behaviour. */
  const lastPageTarget = useCallback(
    () =>
      clampPage(
        isQuranMode
          ? resolveQuranResumePage(range.end, sessionRef.current.lastReadPage)
          : sessionRef.current.lastReadPage,
        range.start,
        range.end,
      ),
    [isQuranMode, range.start, range.end],
  );

  /* Page-based ward progress — derived from the session's monotonic highest
     page, never from a manual flip counter. Opening the ward counts page 1
     (1/25 → 4%); reaching the last page counts 25/25 → 100%. */
  const quranPct = useMemo(() => {
    if (isQuranMode && rangeTotal > 0) {
      return clampValue(
        ((Math.max(0, (page ?? range.start) - range.start + 1)) / rangeTotal) * 100,
        0,
        100,
      );
    }
    return 0;
  }, [isQuranMode, rangeTotal, range.start, page]);

  const quranProgress = isQuranMode
    ? Math.max(0, (page ?? range.start) - range.start + 1)
    : 0;

  /* Confirmed pages in the ward. 0 at the start; +1 for every page explicitly
     recorded. The last page must be recorded too — merely landing on it never
     completes the ward. */
  const wardReached = isQuranMode ? 0 : wardReachedOf(session, range.start, range.end);
  const wardPct = clampValue(rangeTotal > 0 ? (wardReached / rangeTotal) * 100 : 0, 0, 100);
  const wardDone = isQuranMode ? false : wardIsComplete(session);
  const donePct = isQuranMode ? quranPct : wardPct;
  /* What the bare-state corner says. A ward is counted in pages, because a
     25-page ward moves in 4% steps and a reader on the first page watched a
     0% that could not move until the page was confirmed. Free reading keeps
     the mushaf percentage, and shows nothing at all while it still rounds to
     zero — the same rule the bar beside it already followed. */
  const cornerFigure = isQuranMode
    ? Math.round(donePct) > 0
      ? `${Math.round(donePct)}%`
      : ""
    : `${wardReached} / ${rangeTotal}`;
  const remainingPages = Math.max(0, rangeTotal - (isQuranMode ? quranProgress : wardReached));

  const isDone = isQuranMode
    ? page === range.end && range.end > range.start
    : wardDone && !!session.completed;
  const loading = page === null;

  const areaObsRef = useRef<ResizeObserver | null>(null);
  const stageElRef = useRef<HTMLDivElement | null>(null);
  const areaCb = useCallback((el: HTMLDivElement | null) => {
    stageElRef.current = el;
    if (areaObsRef.current) {
      areaObsRef.current.disconnect();
      areaObsRef.current = null;
    }
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect;
      setArea((cur) =>
        cur && Math.abs(cur.w - r.width) < 1 && Math.abs(cur.h - r.height) < 1
          ? cur
          : { w: r.width, h: r.height },
      );
    });
    ro.observe(el);
    areaObsRef.current = ro;
  }, []);

  /* Auto-scroll / speed state — persisted with the session on every change. */
  const [autoScrollOn, setAutoScrollOn] = useState<boolean>(
    () => session.autoScrollEnabled ?? false,
  );
  const [scrollSpeed, setScrollSpeed] = useState<number>(() =>
    initialScrollSpeed(session.scrollSpeed),
  );
  const [autoPaused, setAutoPaused] = useState(false);
  const [speedOpen, setSpeedOpen] = useState(false);

  /* ---- Reader dialog accessibility ----
     Ten bottom sheets are rendered in this component. Each one declared
     itself to nobody: no dialog role, no accessible name, no Escape key, and
     focus was free to wander out into the page behind while a sheet was open.

     The role goes on each sheet's backdrop rather than its panel. The backdrop
     wraps the panel and nothing else, so trapping focus within it is exactly
     trapping focus within the sheet — and putting it there means only the
     opening tags change, with no closing-tag surgery in a 3,600-line file.
     Contract implemented by useDialogA11y (same as the shared Sheet). */
  const infoSheetRef = useRef<HTMLDivElement>(null);
  const wardSheetRef = useRef<HTMLDivElement>(null);
  const toolsPanelRef = useRef<HTMLDivElement>(null);
  const textSheetRef = useRef<HTMLDivElement>(null);
  const themeSheetRef = useRef<HTMLDivElement>(null);
  const searchSheetRef = useRef<HTMLDivElement>(null);
  const jumpSheetRef = useRef<HTMLDivElement>(null);
  const indexSheetRef = useRef<HTMLDivElement>(null);
  const marksSheetRef = useRef<HTMLDivElement>(null);
  const speedSheetRef = useRef<HTMLDivElement>(null);
  const setupSheetRef = useRef<HTMLDivElement>(null);

  useDialogA11y(infoOpen, () => setInfoOpen(false), infoSheetRef);
  useDialogA11y(wardOpen, () => setWardOpen(false), wardSheetRef);
  useDialogA11y(toolsOpen, () => setToolsOpen(false), toolsPanelRef);
  useDialogA11y(textSizeOpen, () => setTextSizeOpen(false), textSheetRef);
  useDialogA11y(themeOpen, () => setThemeOpen(false), themeSheetRef);
  useDialogA11y(searchOpen, () => setSearchOpen(false), searchSheetRef);
  useDialogA11y(jumpOpen, () => setJumpOpen(false), jumpSheetRef);
  useDialogA11y(indexOpen, () => setIndexOpen(false), indexSheetRef);
  useDialogA11y(bookmarksOpen, () => setBookmarksOpen(false), marksSheetRef);
  useDialogA11y(speedOpen, () => setSpeedOpen(false), speedSheetRef);
  useDialogA11y(setupOpen, () => setSetupOpen(false), setupSheetRef);

  // When switching modes, save current session to its storage and load the
  // other mode's session. Reset page state so the initial-page effect can
  // re-resolve from the freshly loaded session.
  const handleModeSwitch = useCallback(
    (next: ReaderMode) => {
      if (next === readerMode) return;
      // Save current session first (the save effect will catch it, but be explicit).
      if (readerMode === "quran") saveQuranSession(session);
      else saveSession(session);
      // Load the other mode's session.
      const prev = next === "quran" ? loadQuranSession() : loadSession();
      const targetRange =
        next === "quran"
          ? { start: 1, end: quran.meta ? quran.meta.pages : 604 }
          : data.wardRange;
      setSession(
        defaultSession({
          ...(prev ?? {}),
          source: sessionSeed?.source ?? prev?.source ?? "standalone",
          projectId: sessionSeed?.projectId ?? prev?.projectId ?? null,
          projectName: sessionSeed?.projectName ?? prev?.projectName ?? null,
          wirdId: sessionSeed?.wirdId ?? prev?.wirdId ?? null,
          startPage: targetRange.start,
          endPage: targetRange.end,
          totalPages: targetRange.end - targetRange.start + 1,
          sessionEndTime: null,
          brightness: prev?.brightness ?? 1,
          readAgain: false,
          highestPageReached: prev?.highestPageReached ?? prev?.lastReadPage ?? targetRange.start,
          autoScrollEnabled: prev?.autoScrollEnabled ?? false,
scrollSpeed: clampValue(prev?.scrollSpeed ?? DEFAULT_SCROLL_SPEED, MIN_SCROLL_SPEED, 1),
          completed: false,
          updatedAt: prev?.updatedAt ?? new Date().toISOString(),
          bookmark: Number.isInteger(prev?.bookmark) ? (prev?.bookmark as number) : null,
          bookmarks: sanitizeBookmarks(prev?.bookmarks),
        }),
      );
      setReaderMode(next);
      setPage(null); // triggers the initial-page effect with the new session
      setGlyph(null);
      setCelebration(false);
      setDoneFlash(false);
      setSpeedOpen(false);
      setSetupOpen(false);
    },
    [readerMode, session, sessionSeed, data, quran.meta, setSpeedOpen],
  );

  const pageBoxRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<ViewState>(ZERO);
  const advancingRef = useRef(false);
  /* Set while the guided reading flow turns pages so the page-settle effect
     keeps the reading zoom instead of resetting to fit. */
  const skipResetRef = useRef(false);
  /* Latest rendered page, so the auto-scroll timer never reads a stale value. */
  const pageRef = useRef<number | null>(null);
  /* Set only while the auto-scroll timer turns pages programmatically. */
  const autoTickRef = useRef(false);
  const lastTapTime = useRef(0);
  const singleTimer = useRef<number | null>(null);
  /* Where the pending single tap landed on the printed page (0..1 of the image),
     kept across the double-tap window so a slow second tap still zooms. */
  const pendingTap = useRef<{ x: number; y: number } | null>(null);
  const longPressTimer = useRef<number | null>(null);
  const longPressFired = useRef(false);
  const pressPoint = useRef<{ x: number; y: number } | null>(null);
  const pillTimer = useRef<number | null>(null);
  const toastTimer = useRef<number | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const pageImgRef = useRef<HTMLImageElement | null>(null);
  /* Per-page glyph crop cache; the caller mutates the map then bump `glyph`. */
  const [glyphCache] = useState<Map<number, GlyphBox>>(() => loadGlyphCache());

  const gest = useRef<{
    mode: "none" | "swipe" | "pan" | "pinch";
    startX: number;
    startY: number;
    moved: boolean;
    panX: number;
    panY: number;
    pinchDist: number;
    pinchScale: number;
    pinchMidX: number;
    pinchMidY: number;
    viewStart: ViewState;
  }>({
    mode: "none",
    startX: 0,
    startY: 0,
    moved: false,
    panX: 0,
    panY: 0,
    pinchDist: 0,
    pinchScale: 1,
    pinchMidX: 0,
    pinchMidY: 0,
    viewStart: { ...ZERO },
  });

  const applyViewRaw = useCallback((v: ViewState, spring: boolean) => {
    const el = pageBoxRef.current;
    if (!el) return;
    el.style.transition = spring
      ? "transform 360ms cubic-bezier(0.34,1.56,0.64,1)"
      : "none";
    el.style.transform = `translate3d(${v.tx}px, ${v.ty}px, 0) scale(${v.scale})`;
  }, []);

  const clampPan = useCallback(
    (v: ViewState): ViewState => {
      const pageBox = pageBoxRef.current;
      if (!pageBox || !area) return v;
      const iw = pageBox.offsetWidth * v.scale;
      const ih = pageBox.offsetHeight * v.scale;
      const maxX = Math.max(0, (iw - area.w) / 2);
      const maxY = Math.max(0, (ih - area.h) / 2);
      return {
        scale: Math.max(1, v.scale),
        tx: clampValue(v.tx, -maxX, maxX),
        ty: clampValue(v.ty, -maxY, maxY),
      };
    },
    [area],
  );

  const setViewState = useCallback(
    (v: ViewState, spring: boolean) => {
      const next = clampPan(v);
      viewRef.current = next;
      applyViewRaw(next, spring);
      setView(next);
    },
    [applyViewRaw, clampPan],
  );

  const resetZoom = useCallback((spring = true) => setViewState(ZERO, spring), [setViewState]);

  /* Fit/mode/page changes settle the view from event handlers (not effects)
     so the compiler never sees setState inside an effect body. */
  const switchFit = useCallback(
    (id: MushafFitId) => {
      setFitMode(id);
      saveMushafFit(id);
      resetZoom(false);
      tryVibrate(15);
    },
    [resetZoom],
  );

  /* Text size = the persisted page-fit steps, so nothing is stretched and the
     scan keeps its exact aspect ratio. "A" resets to the whole page. */
  const stepTextSize = useCallback(
    (dir: 1 | -1) => {
      const current = SIZE_ORDER.indexOf(fitMode);
      const next = SIZE_ORDER[Math.max(0, Math.min(SIZE_ORDER.length - 1, current + dir))];
      if (next && next !== fitMode) switchFit(next);
    },
    [fitMode, switchFit],
  );
  const resetTextSize = useCallback(() => {
    if (fitMode !== "page") switchFit("page");
  }, [fitMode, switchFit]);

  /* Measure the glyph block of the current page once (cached in localStorage),
     so the verse area — not the transparent margins — fills the stage. */
  const measureGlyphRow = useCallback((pageNum: number, el: HTMLImageElement | null) => {
    if (pageNum <= 0 || !el) return;
    const pre = precomputedGlyph(pageNum);
    if (pre) {
      setGlyph(pre);
      return;
    }
    const cached = glyphCache.get(pageNum);
    if (cached) {
      setGlyph(cached);
      return;
    }
    const box = measureGlyphBox(el);
    if (box) {
      /* Bounded cache: keep the most recent pages only, so a long reading
         session never grows the in-memory map or the persisted copy. */
      while (glyphCache.size >= 12) {
        const oldest = glyphCache.keys().next().value;
        if (oldest === undefined) break;
        glyphCache.delete(oldest);
      }
      glyphCache.set(pageNum, box);
      persistGlyphCache(glyphCache);
    }
    setGlyph(box);
  }, [glyphCache]);

  /* On page/mode switches the cached crop (or none) applies instantly until
     the new img loads and re-measures. Handled in goTo/initial/mode-switch
     below — no render-sync effect needed. */

  /* Area changes after zoomed-in need the view reset to zero (defined after
     applyViewRaw so the callback is already hoisted — eslint forbids use-before-declare). */
  useEffect(() => {
    if (!area) return;
    if (viewRef.current.scale <= 1.02) return;
    const next = { ...ZERO };
    viewRef.current = next;
    applyViewRaw(next, false);
    setView(next);
  }, [area, applyViewRaw]);

  useEffect(() => {
    if (page !== null) return;
    if (!data.loaded) return;
    const s = sessionRef.current;
    const saved = isQuranMode
      ? resolveQuranResumePage(range.end, s.lastReadPage)
      : loadLastPage();
    /* A new ward range opens on its first page and starts empty. The same ward
       reopened always resumes on the page he stopped at: the reader must never
       push him back to the ward's first page just because the app restarted. */
    const fresh = !isQuranMode && !customRange && !mountSeed.sameWard;
    let target: number;
    if (isQuranMode) {
      // The full mushaf has one fixed range. Restore the persisted page directly:
      // the ward-style "land on start" path would overwrite quran-page with the
      // start page on every remount (including tafsir Back).
      target = saved;
    } else if (fresh) {
      // New ward (or the app's range moved): open at the start page only
      // and reset this session's page-based progress.
      target = range.start;
      patchSession({
        lastReadPage: range.start,
        highestPageReached: range.start,
        recordedPages: [],
        completedPages: 0,
        completed: false,
        readAgain: false,
        resumeDismissed: false,
        sessionStartTime: new Date().toISOString(),
        sessionEndTime: null,
        updatedAt: new Date().toISOString(),
      });
    } else if (s.readAgain) {
      target = s.startPage;
    } else if (s.lastReadPage >= range.start && s.lastReadPage <= range.end) {
      // Reopen of the same ward: land on the page he stopped at, in ward mode
      // and in the full mushaf alike.
      target = s.lastReadPage;
    } else if (saved >= range.start && saved <= range.end) {
      target = saved;
    } else {
      target = range.start;
    }
    target = clampPage(target, range.start, range.end);
    setPage(target);
    setGlyph(precomputedGlyph(target) ?? glyphCache.get(target) ?? null);
    patchSession({ lastReadPage: target });
  }, [
    page,
    range.start,
    range.end,
    isQuranMode,
    isDone,
    patchSession,
    glyphCache,
    customRange,
    data.loaded,
    mountSeed.sameWard,
  ]);

  useEffect(() => {
    if (page === null) return;
    if (skipResetRef.current) {
      skipResetRef.current = false;
      return;
    }
    resetZoom(false);
  }, [page, resetZoom]);

  /* Keep the auto-scroll timer's page snapshot in sync. */
  useEffect(() => {
    pageRef.current = page;
  }, [page]);

  const lastSavedRef = useRef(0);
  useEffect(() => {
    if (page === null) return;
    if (lastSavedRef.current === page) return;
    lastSavedRef.current = page;
    if (isQuranMode) saveQuranResumePage(page, range.end);
    else saveLastPage(page);
    patchSession({ lastReadPage: page });
  }, [page, patchSession, isQuranMode, range.end]);

  /* Record a page the moment it is finished. A page counts when the reader
     turns forward past it (it was read and left) or when the finish button is
     pressed. Recording is idempotent, so walking back and forth or reopening a
     page never counts it twice. Merely arriving on a page — including the last
     one — records nothing, so a ward can never complete just by opening it. */
  const recordPage = useCallback(
    (target: number) => {
      const s = sessionRef.current;
      const res = recordWardPage(s, target);
      if (res.added === 0) return;
      const wasComplete = wardIsComplete(s);
      patchSession({
        recordedPages: res.recordedPages,
        completedPages: res.reached,
        completed: res.complete,
        ...(res.complete ? { sessionEndTime: new Date().toISOString() } : {}),
        updatedAt: new Date().toISOString(),
      });
      // Mirror the absolute count into the app-level ward data (ring + history)
      // so Home and the reader can never disagree about today's progress.
      data.setProgressValue(res.reached);
      quran.markPageRead(res.added);
      if (res.complete && !wasComplete) {
        // Ground the reflection in the exact printed pages just finished.
        // Custom ranges count too: those pages were really read, even when they
        // are not today's assigned ward.
        quran.setWardReflection(res.recordedPages);
        if (!customRange) {
          data.completeToday();
          quran.completeWard();
        }
        window.setTimeout(() => setCelebration(true), 280);
      }
    },
    [patchSession, data, quran, customRange],
  );

  /* Page turns: leaving a page forward is what "finishing" it means. Jumping
     several pages forward records only the page actually left, never the pages
     skipped over. */
  const lastPageRef = useRef<number | null>(null);
  useEffect(() => {
    const prev = lastPageRef.current;
    lastPageRef.current = page;
    if (page === null || prev === null || isQuranMode) return;
    if (page <= prev) return;
    recordPage(prev);
  }, [page, isQuranMode, recordPage]);

  const info = useMemo(
    () =>
      page === null || !quran.dataset || !quran.meta
        ? null
        : pageInfo(quran.dataset, quran.meta, page),
    [quran, page],
  );

  const wardStartInfo = useMemo(
    () =>
      quran.dataset && quran.meta ? pageInfo(quran.dataset, quran.meta, range.start) : null,
    [quran, range.start],
  );

  /* Surah index: start/end printed pages per surah (ward mode: intersecting only). */
  const surahIndex = useMemo(() => {
    const dataset = quran.dataset;
    const meta = quran.meta;
    if (!dataset || !meta) return [];
    const chapters = dataset.chapters;
    const rows = chapters.map((c, i) => {
      const gid = getGlobalId(c.id, 1, chapters);
      const start = gid !== null ? (meta.pageByAyah[gid - 1] ?? 1) : 1;
      const nextGid =
        i + 1 < chapters.length ? getGlobalId(chapters[i + 1].id, 1, chapters) : null;
      const end =
        nextGid !== null ? (meta.pageByAyah[nextGid - 1] ?? 605) - 1 : 604;
      return {
        id: c.id,
        name: c.name,
        transliteration: c.transliteration,
        count: c.ayahCount,
        start,
        end,
      };
    });
    if (isQuranMode) return rows;
    return rows.filter((r) => r.end >= range.start && r.start <= range.end);
  }, [quran.dataset, quran.meta, isQuranMode, range.start, range.end]);

  const filteredSurahs = useMemo(() => {
    const q = indexQuery.trim().toLowerCase();
    if (!q) return surahIndex;
    return surahIndex.filter(
      (r) => r.name.includes(indexQuery.trim()) || r.transliteration.toLowerCase().includes(q),
    );
  }, [surahIndex, indexQuery]);

  /* Verse search → printed page mapping for the search sheet. */
  const searchResults = useMemo(() => {
    const dataset = quran.dataset;
    const meta = quran.meta;
    const query = searchQuery.trim();
    if (!searchOpen || query.length < 2 || !dataset || !meta) return [];
    return quran
      .search(query, 30)
      .map((r) => {
        const gid = getGlobalIdOfRef(r.ref, dataset);
        const page = gid !== null ? (meta.pageByAyah[gid - 1] ?? null) : null;
        const resolved = resolveAyah(r.ref, dataset);
        return {
          ref: r.ref,
          text: r.text,
          page,
          surah: resolved?.chapter.name ?? "",
          ayah: resolved?.verse.number ?? 0,
        };
      })
      .filter((r) => r.page !== null);
  }, [searchOpen, searchQuery, quran]);

  /* Surah-name hits (Arabic name or latin transliteration) so typing a surah
     name jumps straight to its first page instead of scattering verse hits. */
  const surahSearchResults = useMemo(() => {
    const dataset = quran.dataset;
    const meta = quran.meta;
    const query = searchQuery.trim();
    if (!searchOpen || query.length < 2 || !dataset || !meta) return [];
    const qNorm = makeNormalizedIndex(query);
    const qLower = query.toLowerCase();
    return dataset.chapters
      .filter(
        (c) =>
          (qNorm.length > 0 && makeNormalizedIndex(c.name).includes(qNorm)) ||
          c.transliteration.toLowerCase().includes(qLower)
      )
      .slice(0, 4)
      .map((c) => {
        const gid = getGlobalIdOfRef(`${c.id}:1`, dataset);
        const page = gid !== null ? (meta.pageByAyah[gid - 1] ?? null) : null;
        return { id: c.id, name: c.name, ayahCount: c.ayahCount, page };
      })
      .filter((r) => r.page !== null);
  }, [searchOpen, searchQuery, quran]);

  /* Juz index: start page + opening surah per juz (ward mode: intersecting only). */
  const juzIndex = useMemo(() => {
    const dataset = quran.dataset;
    const meta = quran.meta;
    if (!dataset || !meta) return [];
    const rows: { juz: number; start: number; end: number; surah: string }[] = [];
    for (let j = 1; j <= 30; j += 1) {
      const firstIdx = meta.juzByAyah.findIndex((v) => v === j);
      if (firstIdx === -1) continue;
      const start = meta.pageByAyah[firstIdx] ?? 1;
      const nextIdx = meta.juzByAyah.findIndex((v) => v === j + 1);
      const end = nextIdx === -1 ? 604 : (meta.pageByAyah[nextIdx] ?? 605) - 1;
      const ref = refFromGlobalId(dataset, firstIdx + 1);
      const resolved = ref ? resolveAyah(ref, dataset) : null;
      rows.push({ juz: j, start, end, surah: resolved?.chapter.name ?? "" });
    }
    if (isQuranMode) return rows;
    return rows.filter((r) => r.end >= range.start && r.start <= range.end);
  }, [quran.dataset, quran.meta, isQuranMode, range.start, range.end]);

  /* The dark theme has no drawn frame, so its fit keeps no frame gap: the
     page uses the full stage width (the halo still protects edge glyphs). */
  const fit = area ? fitGlyph(area, fitMode, glyph, isDarkMushafTheme(mushafTheme) ? 0 : 1) : null;
  /* A page with few lines (page 2 of al-Baqarah, the surah openers, the last
     pages) has an ink box far shorter than the stage. Centred, it reads as an
     island floating in blank paper. It is anchored to the top instead, so the
     blank falls below it exactly like the printed page. Amr, 2026-12-18. */
  const PAGE_TOP_PAD = 6;
  const pageIsShort = !!fit && !!area && fit.h < area.h * 0.82;

  const showPill = useCallback((p: number, done: number, total: number) => {
    if (pillTimer.current !== null) window.clearTimeout(pillTimer.current);
    setPill({ key: Date.now(), page: p, done, total, fading: false });
    pillTimer.current = window.setTimeout(() => {
      setPill((cur) => (cur ? { ...cur, fading: true } : cur));
      pillTimer.current = window.setTimeout(() => setPill(null), 420);
    }, PILL_SHOW_MS);
  }, []);

  const openInfo = useCallback(() => {
    setInfoOpenedAt(Date.now());
    setInfoOpen(true);
  }, []);

  const showToast = useCallback((msg: string) => {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    setToastMsg(msg);
    toastTimer.current = window.setTimeout(() => setToastMsg(null), 1800);
  }, []);

  /* Orientation is best-effort. `screen.orientation.lock` is missing on many
     webviews and can reject on the web; we never pretend it worked — an
     unsupported device gets an honest toast instead of a silent no-op. */
  const toggleOrientation = useCallback(async () => {
    if (typeof screen === "undefined" || typeof window === "undefined") {
      showToast(t("mushaf.orientationUnsupported"));
      return;
    }
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (value: "portrait" | "landscape") => Promise<void>;
    };
    if (typeof orientation?.lock !== "function") {
      showToast(t("mushaf.orientationUnsupported"));
      return;
    }
    const landscape = window.matchMedia("(orientation: landscape)").matches;
    try {
      await orientation.lock(landscape ? "portrait" : "landscape");
      showToast(t(landscape ? "mushaf.orientationPortrait" : "mushaf.orientationLandscape"));
    } catch {
      showToast(t("mushaf.orientationUnsupported"));
    }
  }, [showToast, t]);

  /* Give the device its orientation back when the reader closes. */
  useEffect(() => {
    return () => {
      try {
        screen.orientation?.unlock?.();
      } catch {
        /* best effort only */
      }
    };
  }, []);

  /* Error report: prefilled share text (surah • page • position), sent
     through the system share sheet, clipboard as fallback. */
  const reportPageError = useCallback(async () => {
    const where =
      page !== null && info
        ? `${info.surah} — ${t("mushaf.pageNumber", { page: String(info.page) })} • ${t(
            "mushaf.posLine",
            {
              j: String(info.juz),
              h: String(info.hizb),
              q: String(info.quarter),
            },
          )}`
        : "";
    const text = `${t("mushaf.reportIntro")}\n${where}\n${new Date().toISOString().slice(0, 10)}`;
    setToolsOpen(false);
    if (navigator.share) {
      try {
        await navigator.share({ text });
        return;
      } catch {
        // fall through to clipboard (user dismissed or share unavailable)
      }
    }
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return;
    }
    showToast(t("mushaf.reportCopied"));
  }, [page, info, t, showToast]);

  /* Reader-owned tafsir opens the same grounded reflection sheet as Home. If the
     host supplied a full-ayah route, the sheet's deep link uses it and closes
     the reader first; otherwise the sheet still works on its own. */
  /* The ayahs printed on this page, in reading order. The single-ayah sheet
     uses them so the reader can step to the next/previous ayah without closing
     it: reading tafsir ayah by ayah instead of tapping, closing, tapping. */
  const pageAyahRefs = useMemo(
    () =>
      page !== null && quran.dataset && quran.meta
        ? pageAyahs(quran.dataset, quran.meta, page).map((a) => a.ref)
        : [],
    [page, quran.dataset, quran.meta],
  );

  const handleOpenAyah = useCallback(
    (ayahId: string) => {
      setTafsirOpen(false);
      setToolsOpen(false);
      onOpenAyah?.(ayahId);
    },
    [onOpenAyah],
  );

  const goTo = useCallback(
    (
      next: number,
      done?: number,
      silent = false,
      flow: "down" | "up" | null = null,
      keepZoom = false,
    ) => {
      const clamped = clampPage(next, range.start, range.end);
      setFlowDir(flow);
      // Keep the reading zoom only when the caller re-anchors the pan itself
      // (recitation follow); every other turn goes back to fit.
      if (keepZoom) skipResetRef.current = true;
      setPage(clamped);
      setGlyph(precomputedGlyph(clamped) ?? glyphCache.get(clamped) ?? null);
      setImgError(false);
      if (!keepZoom) resetZoom(false);
      /* Any explicit jump (a bookmark, the jump sheet, the page arrows) means
         the reader wants that single page, so the continuous scroll closes. */
      if (!silent && scrollMode) {
        setScrollMode(false);
        setScrollAuto(false);
        setScrollWin(null);
        setWalkDir(null);
      }
      if (!silent) {
        showPill(
          clamped,
          done ??
            (isQuranMode
              ? clamped - range.start + 1
              : wardReachedOf(sessionRef.current, range.start, range.end)),
          rangeTotal,
        );
      }
    },
    [range.start, range.end, rangeTotal, resetZoom, showPill, isQuranMode, glyphCache, scrollMode],
  );

  /* Step to the neighbouring ayah anywhere in the mushaf, turning the page when
     the neighbour is printed on another page. Bounded by the first and last ayah
     of the Quran, so it never runs off either end. */
  const [tapSurah, tapNumber] = tapAyah ? tapAyah.split(":").map(Number) : [0, 0];
  const chapters = quran.dataset?.chapters ?? [];
  const lastChapter = chapters[chapters.length - 1];
  const canStepPrev = !!tapAyah && (tapSurah > 1 || tapNumber > 1);
  const canStepNext =
    !!tapAyah &&
    (tapSurah < 114 || tapNumber < (lastChapter?.ayahCount ?? 6));

  const stepAyah = useCallback(
    (dir: -1 | 1) => {
      if (!tapAyah || !quran.dataset || !quran.meta) return;
      const [s, a] = tapAyah.split(":").map(Number);
      const list = quran.dataset.chapters;
      const chapter = list.find((c) => c.id === s);
      if (!chapter) return;
      let ns = s;
      let na = a + dir;
      if (na < 1) {
        if (s <= 1) return;
        ns = s - 1;
        na = list.find((c) => c.id === ns)?.ayahCount ?? 1;
      } else if (na > chapter.ayahCount) {
        if (s >= 114) return;
        ns = s + 1;
        na = 1;
      }
      const gid = getGlobalId(ns, na, list);
      if (gid === null) return;
      const target = quran.meta.pageByAyah[gid - 1];
      if (target !== undefined && target !== page) goTo(target);
      setTapAyah(`${ns}:${na}`);
      if (target === undefined || target === page) {
        markAyah(target ?? page ?? 0, `${ns}:${na}`);
      }
    },
    [tapAyah, quran.dataset, quran.meta, page, goTo, markAyah],
  );

  /* Auto-scroll engine: turns one page forward at a time. Reaching the last
     page stops (the progress effect celebrates).

     The interval is derived from the page that is on screen, so a sparse page
     is not held for as long as a dense one. It is rebuilt whenever the page
     changes, which also means the dwell for the next page is computed just
     before it is shown. */
  useEffect(() => {
    if (!autoScrollOn || autoPaused || isQuranMode || celebration || page === null || isDone) return;
    /* Falls back to the flat base when the dataset or page metadata is not
       loaded, which is exactly the previous behaviour. */
    const factor =
      quran.dataset && quran.meta && page !== null
        ? pageDwellFactor(quran.dataset, quran.meta, page)
        : 1;
    const intervalMs = (AUTO_SCROLL_BASE_MS / Math.max(MIN_SCROLL_SPEED, scrollSpeed)) * factor;
    const iv = window.setInterval(() => {
      const cur = pageRef.current;
      if (cur === null) return;
      if (cur >= range.end) {
        setAutoPaused(true);
        window.clearInterval(iv);
        return;
      }
      autoTickRef.current = true;
      goTo(cur + 1, undefined, true);
      autoTickRef.current = false;
    }, intervalMs);
    return () => window.clearInterval(iv);
  }, [
    autoScrollOn,
    autoPaused,
    isQuranMode,
    celebration,
    isDone,
    scrollSpeed,
    range.end,
    page,
    quran.dataset,
    quran.meta,
    goTo,
  ]);

  const goNextP = useCallback(() => {
    if (walkDir !== null) endWalk();
    if (page !== null && page < range.end && !advancingRef.current) goTo(page + 1);
  }, [page, range.end, goTo, walkDir, endWalk]);

  const goPrevP = useCallback(() => {
    if (walkDir !== null) endWalk();
    if (page !== null && page > range.start && !advancingRef.current) goTo(page - 1);
  }, [page, range.start, goTo, walkDir, endWalk]);

  /* Wake lock while the reader is open (best-effort). */
  useEffect(() => {
    let disposed = false;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> };
    };
    nav.wakeLock
      ?.request?.("screen")
      .then((wl) => {
        if (disposed) {
          wl.release().catch(() => {});
        } else {
          wakeLockRef.current = wl;
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
      wakeLockRef.current?.release?.().catch(() => {});
      wakeLockRef.current = null;
    };
  }, []);

  /* The per-ayah tap map is a single static asset: warm it when the reader opens
     so the first tap resolves immediately instead of falling back to the tools
     toggle. A failed load simply leaves every tap on the old behaviour. */
  useEffect(() => {
    let alive = true;
    void loadAyahMap().then((m) => {
      if (alive && m) setAyahMap(m);
    });
    return () => {
      alive = false;
    };
  }, []);

  const toggleZoom = useCallback(() => {
    if (viewRef.current.scale > 1.05) resetZoom(true);
    else setViewState({ scale: 2.2, tx: 0, ty: 0 }, true);
  }, [resetZoom, setViewState]);

  /* ── Immersive reading ────────────────────────────────────────────────
        The Android status and navigation bars are hidden by the native
        SystemBars plugin while this reader is mounted and given back when it
        closes, so the rest of Wardi keeps its status bar. Android is allowed
        to reveal the bars transiently when the user swipes from an edge (the
        behaviour set in MainActivity); we never fight that gesture — we only
        re-assert the reader state when the app comes back to the foreground. */
  useEffect(() => {
    setImmersive(true);
    const reassert = () => {
      if (!document.hidden) setImmersive(true);
    };
    document.addEventListener("visibilitychange", reassert);
    return () => {
      document.removeEventListener("visibilitychange", reassert);
      setImmersive(false);
    };
  }, []);

  /* ── Bar heights as a fixed reserved band ─────────────────────────────
        The bars are overlays (they never take layout space and never move the
        page when they appear), and the page is sized and centred inside the
        band they occupy, so a shown bar can never sit on top of a line of the
        Quran.

        The band is measured ONCE per layout state — mount, rotation, a mode
        change — and never when the tools toggle. It used to carry `chrome` as
        a dependency, so every tap re-measured the header and the footer and
        wrote the result into the main's animated padding: the stage resized
        under its ResizeObserver, the page was re-fitted, and the mushaf grew,
        shrank and shook on every touch (Amr's video, 2026-12-23). Nothing in
        this effect reads the chrome state now: a tap changes opacity and
        transform only, so the page's box cannot move. */
  const shellRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const footerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;
    const apply = () => {
      /* Bare reading reserves only what the always-visible overlays need
         (the position pill up top, the page number at the foot), so the page
         fills the screen. The moment the tools show, the reservation grows to
         the bars' full measured height so a revealed bar can never sit on the
         Quran text — the page just re-centres in the smaller band, and the
         main's padding transition makes that shift a smooth slide. */
      /* Round 36 (Amr, 2026-12-03: "when I tap, only the bars move, the mushaf
         stays fixed"): the reservation no longer follows the chrome state. It
         is always the bare one (the header's first row, the foot band), so
         showing or hiding the bars never resizes or re-centres the page; the
         revealed bars simply float over it. */
      /* Round 39 (Amr, 2026-12-03: "use the page on the left", his full-size
         reference): the reservation is the bare one again (the header's first
         row and the foot band). The page is as large as his reference and
         never moves on a tap; the revealed bars float over the first and last
         lines while they show. */
      const hdr = headerRef.current;
      const firstRow = hdr?.firstElementChild as HTMLElement | null;
      /* Round 43 (Amr, 2026-12-05: no ayah may ever be covered by a bar): the
         reservation is the bars' FULL height, whether they show or not, so the
         page always sits between them and still never moves on a tap. */
      void firstRow;
      const top = hdr ? hdr.scrollHeight : 0;
      const bot = footerRef.current?.offsetHeight ?? 0;
      shell.style.setProperty("--mushaf-bar-top-h", `${top}px`);
      shell.style.setProperty("--mushaf-bar-bot-h", `${bot}px`);
    };
    apply();
    const ro = new ResizeObserver(apply);
    if (headerRef.current) ro.observe(headerRef.current);
    if (footerRef.current) ro.observe(footerRef.current);
    return () => ro.disconnect();
  }, [celebration, scrollMode, isDone]);

  /* ── Transient chrome ─────────────────────────────────────────────────
        Header and footer are overlays over the page: hidden on open, revealed
        by a tap on the page, and hidden again by a second tap, by the tap on
        the page while they show, or by the five-second idle timer. Because
        they are overlays they never re-flow the page, so the reading position
        never moves. */
  const clearChromeTimer = useCallback(() => {
    if (chromeTimer.current !== null) {
      window.clearTimeout(chromeTimer.current);
      chromeTimer.current = null;
    }
  }, []);

  const clearLongPress = useCallback(() => {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  }, []);

  /* A held finger that never travels opens the page's ayah list instead of
     toggling the chrome. The timer is cancelled by any real movement, by a
     second finger, or by the finger lifting before LONG_PRESS_MS. */
  const armLongPress = useCallback(() => {
    clearLongPress();
    longPressFired.current = false;
    longPressTimer.current = window.setTimeout(() => {
      longPressTimer.current = null;
      const gg = gest.current;
      if (gg.mode === "swipe" && !gg.moved && viewRef.current.scale <= 1.02) {
        longPressFired.current = true;
        gg.mode = "none";
        if (singleTimer.current !== null) {
          window.clearTimeout(singleTimer.current);
          singleTimer.current = null;
        }
        tryVibrate(12);
        /* A hold on an ayah opens that ayah's options (meaning, tafsir...).
           A hold on empty paper falls back to the page's ayah list. */
        const ref = pressPoint.current
          ? ayahAt(peekAyahMap(), pageRef.current, pressPoint.current.x, pressPoint.current.y)
          : null;
        if (ref) {
          setTapAyah(ref);
          if (pageRef.current !== null) markAyah(pageRef.current, ref);
        } else {
          setAyahsOpen(true);
        }
      }
    }, LONG_PRESS_MS);
  }, [clearLongPress, markAyah]);

  const showChrome = useCallback(() => {
    setChrome(true);
    clearChromeTimer();
    chromeTimer.current = window.setTimeout(() => {
      chromeTimer.current = null;
      setChrome(false);
      setToolsOpen(false);
    }, CHROME_HIDE_MS);
  }, [clearChromeTimer]);

  const hideChrome = useCallback(() => {
    clearChromeTimer();
    setChrome(false);
    setToolsOpen(false);
  }, [clearChromeTimer]);

  /* Re-arm the auto-hide without forcing chrome visible (toolbar taps). */
  const pokeChrome = useCallback(() => {
    clearChromeTimer();
    chromeTimer.current = window.setTimeout(() => {
      chromeTimer.current = null;
      setChrome(false);
      setToolsOpen(false);
    }, CHROME_HIDE_MS);
  }, [clearChromeTimer]);

  /* Closing the tools returns to the reading surface and re-arms auto-hide:
     the panel is a transient overlay, never a second persistent toolbar. */
  const closeTools = useCallback(() => {
    setToolsOpen(false);
    pokeChrome();
  }, [pokeChrome]);

  /* Keep the mode-writing handle current (assigned in an effect, never during
     render). */
  useEffect(() => {
    patchSessionRef.current = patchSession;
  }, [patchSession]);

  /* The reader reopens in the mode it was left in (the session already keeps
     the last page, so the scroll lands on that page). Runs once, after mount,
     because the session object is not available while the state is created. */
  useEffect(() => {
    if (!sessionRef.current.scrollOpen) return;
    scrollAnchored.current = false;
    setScrollMode(true);
    setWalkDir(1);
    /* eslint-disable-next-line react-hooks/set-state-in-effect -- reopen in the mode the reader was left in */
  }, []);

  /* Leaving the reader must not leave a timer behind. */
  useEffect(() => clearChromeTimer, [clearChromeTimer]);
  useEffect(() => clearLongPress, [clearLongPress]);

  /* No auto-hide while any sheet/menu is open. Opening a sheet also pauses the
     auto-scroll so pages don't turn underneath the overlay. */
  const anySheetOpen =
    infoOpen ||
    wardOpen ||
    jumpOpen ||
    indexOpen ||
    bookmarksOpen ||
    toolsOpen ||
    textSizeOpen ||
    tafsirOpen ||
    tapAyah !== null ||
    ayahsOpen ||
    searchOpen ||
    reciterOpen ||
    themeOpen ||
    speedOpen ||
    setupOpen;
  /* eslint-disable react-hooks/set-state-in-effect -- pause auto-scroll when a sheet opens */
  useEffect(() => {
    if (anySheetOpen) {
      if (autoScrollOn && !autoPaused && !isQuranMode) setAutoPaused(true);
      clearChromeTimer();
    } else if (chrome) {
      pokeChrome();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anySheetOpen, chrome, clearChromeTimer, pokeChrome]);
  /* eslint-enable react-hooks/set-state-in-effect */

  /* A tap on the page toggles the tools: hidden → shown, shown → hidden.
     Double tap stays reserved for zoom, page turns stay on swipes, and taps on
     the tools themselves never reach this handler (they are a separate
     overlay layer, not children of the page surface). */
  /* Where a tap landed on the printed page, as 0..1 of the page image. The live
     element is measured so zoom, pan and fit mode are already accounted for. */
  const tapPoint = useCallback((clientX: number, clientY: number) => {
    const el = pageImgRef.current;
    if (!el) return null;
    const box = el.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) return null;
    const x = (clientX - box.left) / box.width;
    const y = (clientY - box.top) / box.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return null;
    return { x, y };
  }, []);

  const onSingleTap = useCallback(() => {
    /* Round 32 (Amr, 2026-12-03: "single tap anywhere shows the tools, tap
       again hides them; long-press opens the ayah's menu"): a single tap no
       longer picks the ayah under the finger — it always toggles the tools
       bar. Picking an ayah belongs to the long-press now. */
    pendingTap.current = null;
    if (chrome) hideChrome();
    else showChrome();
  }, [chrome, hideChrome, showChrome]);

  const onDoubleTap = useCallback(() => {
    /* Amr, 2026-12-27: while the hands-free descent is running, one tap
       pauses it; a double tap
       picks the same page up again at the same speed. The page and the speed
       are state, so resuming is only clearing the pause — nothing restarts at
       the first page and no setting is rewritten. Zoom stays the double tap
       for a reader with no descent session running. */
    /* A walk the touch just stopped: the second tap of the double picks it up
       again from the same place, at the speed it was already running. */
    if (
      walkDir === null &&
      resumeScrollTop.current !== null &&
      Date.now() - walkStoppedAt.current <= DOUBLE_TAP_MS * 2
    ) {
      startWalkRef.current(walkStoppedDir.current);
      return;
    }
    if (autoScrollOn && !isQuranMode && !isDone) {
      setAutoPaused(false);
      return;
    }
    toggleZoom();
  }, [autoScrollOn, isQuranMode, isDone, setAutoPaused, toggleZoom, walkDir]);

  const handleTap = useCallback(() => {    const now = Date.now();
    if (now - lastTapTime.current < DOUBLE_TAP_MS) {
      lastTapTime.current = 0;
      if (singleTimer.current !== null) {
        window.clearTimeout(singleTimer.current);
        singleTimer.current = null;
      }
      onDoubleTap();
      return;
    }
    lastTapTime.current = now;
    singleTimer.current = window.setTimeout(() => {
      singleTimer.current = null;
      onSingleTap();
    }, DOUBLE_TAP_MS);
  }, [onDoubleTap, onSingleTap]);

  const commitView = useCallback(() => {
    const v = viewRef.current;
    const settled = v.scale <= 1.02 ? { ...ZERO } : clampPan(v);
    viewRef.current = settled;
    applyViewRaw(settled, true);
    setView(settled);
  }, [applyViewRaw, clampPan]);

  const onTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if (celebration) return;
      // Any touch of the mushaf sheet stops a running walk. The position it
      // stopped at is kept: a second tap inside the double-tap window resumes
      // there instead of at the top of the page.
      if (walkDir !== null) {
        resumeScrollTop.current = scrollRef.current ? scrollRef.current.scrollTop : null;
        walkStoppedAt.current = Date.now();
        walkStoppedDir.current = walkDir;
        endWalk();
      }
      // Smart pause: any touch of the mushaf sheet pauses the auto-scroll.
      if (autoScrollOn && !autoPaused && !isQuranMode) setAutoPaused(true);
      const t = e.touches;
      if (singleTimer.current !== null) {
        window.clearTimeout(singleTimer.current);
        singleTimer.current = null;
      }
      const g = gest.current;
      if (t.length === 1) {
        const x = t[0].clientX;
        const y = t[0].clientY;
        g.mode = "swipe";
        g.startX = x;
        g.startY = y;
        g.moved = false;
        g.panX = x;
        g.panY = y;
        g.viewStart = { ...viewRef.current };
        pressPoint.current = tapPoint(x, y);
        armLongPress();
      } else if (t.length === 2) {
        clearLongPress();
        g.mode = "pinch";
        g.pinchDist = touchDist(t[0], t[1]);
        g.pinchScale = viewRef.current.scale;
        g.pinchMidX = (t[0].clientX + t[1].clientX) / 2;
        g.pinchMidY = (t[0].clientY + t[1].clientY) / 2;
        g.viewStart = { ...viewRef.current };
        g.moved = true;
        applyViewRaw(viewRef.current, false);
        tryVibrate(8);
      }
    },
    [celebration, applyViewRaw, autoScrollOn, autoPaused, isQuranMode, walkDir, endWalk, armLongPress, clearLongPress, tapPoint],
  );

  const onTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (celebration) return;
      const t = e.touches;
      const g = gest.current;
      if (g.mode === "pinch" && t.length >= 2) {
        const d = touchDist(t[0], t[1]);
        if (d < 6) return;
        const mx = (t[0].clientX + t[1].clientX) / 2;
        const my = (t[0].clientY + t[1].clientY) / 2;
        const scale = clampValue(g.pinchScale * (d / g.pinchDist), 1, MAX_ZOOM);
        const v = clampPan({
          scale,
          tx: g.viewStart.tx + (mx - g.pinchMidX),
          ty: g.viewStart.ty + (my - g.pinchMidY),
        });
        applyViewRaw(v, false);
        viewRef.current = v;
        return;
      }
      if (g.mode === "swipe" || g.mode === "pan") {
        const x = t[0].clientX;
        const y = t[0].clientY;
        g.moved = true;
        if (Math.hypot(x - g.startX, y - g.startY) > TAP_SLOP_PX) clearLongPress();
        if (viewRef.current.scale > 1.02) {
          g.mode = "pan";
          const v = clampPan({
            scale: viewRef.current.scale,
            tx: g.viewStart.tx + (x - g.panX),
            ty: g.viewStart.ty + (y - g.panY),
          });
          applyViewRaw(v, false);
          viewRef.current = v;
        }
      }
    },
    [celebration, clampPan, applyViewRaw, clearLongPress],
  );

  const onTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      if (celebration) return;
      const g = gest.current;
      clearLongPress();
      if (longPressFired.current) {
        longPressFired.current = false;
        g.mode = "none";
        return;
      }
      if (g.mode === "pinch") {
        if (e.touches.length === 2) return;
        if (e.touches.length === 1) {
          const x = e.touches[0].clientX;
          const y = e.touches[0].clientY;
          g.mode = "pan";
          g.panX = x;
          g.panY = y;
          g.viewStart = { ...viewRef.current };
          g.moved = true;
          return;
        }
        commitView();
        g.mode = "none";
        return;
      }
      if (g.mode === "swipe" || g.mode === "pan") {
        if (g.mode === "pan") {
          commitView();
          g.mode = "none";
          return;
        }
        g.mode = "none";
        const ch = e.changedTouches[0];
        const dx = ch.clientX - g.startX;
        const dy = ch.clientY - g.startY;
        const moved = Math.hypot(dx, dy) > TAP_SLOP_PX;
        if (moved && viewRef.current.scale <= 1.02) {
          if (Math.abs(dx) > SWIPE_THRESHOLD && Math.abs(dy) < Math.abs(dx) * 1.5) {
            // RTL mushaf: pages flow leftward, so the NEXT page comes when the
            // finger swipes to the RIGHT (dx > 0). LTR is the opposite.
            // A manual swipe pauses auto-follow (re-enable from the audio bar).
            const forward = (locale === "ar") === (dx > 0);
            setForwardNav(forward);
            setFollowAudio(false);
            if (forward) goNextP();
            else goPrevP();
          }
          // A manual flip never resumes auto-scroll: onTouchStart pauses it,
          // and only the explicit Resume control may start it again.
        } else if (!moved) {
          const tap = tapPoint(ch.clientX, ch.clientY);
          pendingTap.current = tap;
          handleTap();
        }
        applyViewRaw(ZERO, true);
        viewRef.current = { ...ZERO };
        setView({ ...ZERO });
      }
    },
    [celebration, commitView, goNextP, goPrevP, handleTap, applyViewRaw, locale, clearLongPress, tapPoint],
  );

  /* Desktop/trackpad equivalent of the touch pause: any wheel interaction with
     the mushaf sheet stops a running walk and pauses auto-follow. Like touch,
     it never resumes — that stays an explicit action in the reader toolbar. */
  const onWheel = useCallback(
    () => {
      if (celebration) return;
      if (walkDir !== null) endWalk();
      if (autoScrollOn && !autoPaused && !isQuranMode) setAutoPaused(true);
    },
    [celebration, walkDir, endWalk, autoScrollOn, autoPaused, isQuranMode, setAutoPaused]
  );

  const onTouchCancel = useCallback(() => {
    const g = gest.current;
    g.mode = "none";
    g.moved = false;
    clearLongPress();
    commitView();
  }, [commitView, clearLongPress]);

  const finishPage = useCallback(() => {
    if (isQuranMode) {
      // Quran mode: just advance the page, no ward/quran-store tracking.
      if (page === null || advancingRef.current) return;
      if (walkDir !== null) endWalk();
      advancingRef.current = true;
      setDoneFlash(true);
      tryVibrate(22); // light tick on finish (Amr, round 28)
      let nextPage = page;
      if (page < range.end) nextPage = page + 1;
      const doneNext = nextPage - range.start + 1;
      patchSession({ lastReadPage: nextPage });
      window.setTimeout(() => {
        advancingRef.current = false;
        setDoneFlash(false);
        goTo(nextPage, doneNext);
      }, ADVANCE_MS);
      window.setTimeout(() => {
        showToast(t("mushaf.quranCompleteMsg"));
      }, ADVANCE_MS);
      return;
    }

    // Ward mode: the finish button records the page on screen as read, then
    // advances one printed page. The ward completes only when EVERY page in the
    // range has been recorded — landing on the last page is not enough.
    if (page === null || advancingRef.current) return;
    if (walkDir !== null) endWalk();
    advancingRef.current = true;
    setDoneFlash(true);
    tryVibrate(22); // light tick on finish (Amr, round 28)

    const reached = clampPage(page, range.start, range.end);
    const wasComplete = wardIsComplete(sessionRef.current);
    const res = recordWardPage(sessionRef.current, reached);
    if (res.added > 0) {
      patchSession({
        recordedPages: res.recordedPages,
        completedPages: res.reached,
        completed: res.complete,
        ...(res.complete ? { sessionEndTime: new Date().toISOString() } : {}),
        updatedAt: new Date().toISOString(),
      });
      data.setProgressValue(res.reached);
      quran.markPageRead(res.added);
    }
    if (res.complete && !wasComplete) {
      // Same rule as the page-turn path: custom ranges ground a reflection too.
      quran.setWardReflection(res.recordedPages);
      if (!customRange) {
        data.completeToday();
        quran.completeWard();
      }
      window.setTimeout(() => {
        advancingRef.current = false;
        setDoneFlash(false);
        setCelebration(true);
      }, ADVANCE_MS);
      return;
    }
    if (res.complete) {
      // Already complete: never recount or replay the celebration on a repeat
      // press. Just settle the brief "done" flash and stop.
      window.setTimeout(() => {
        advancingRef.current = false;
        setDoneFlash(false);
      }, ADVANCE_MS);
      return;
    }
    if (reached >= range.end) {
      // Last page is recorded, but some earlier pages are still unconfirmed:
      // never announce completion for a ward that was not fully read.
      window.setTimeout(() => {
        advancingRef.current = false;
        setDoneFlash(false);
        showToast(
          t("mushaf.wardMissingPages", {
            missing: String(Math.max(0, rangeTotal - res.reached)),
          }),
        );
      }, ADVANCE_MS);
      return;
    }

    const next = reached + 1;
    patchSession({ lastReadPage: next });
    window.setTimeout(() => {
      advancingRef.current = false;
      setDoneFlash(false);
      goTo(next);
    }, ADVANCE_MS);
  }, [
    page,
    data,
    quran,
    patchSession,
    goTo,
    isQuranMode,
    range.end,
    range.start,
    rangeTotal,
    customRange,
    t,
    showToast,
    walkDir,
    endWalk,
  ]);

  const readAgain = useCallback(() => {
    setAutoPaused(true);
    setCelebration(false);
    patchSession({
      readAgain: true,
      resumeDismissed: false,
      lastReadPage: range.start,
      highestPageReached: range.start,
      recordedPages: [],
      completedPages: 0,
      completed: false,
      sessionStartTime: new Date().toISOString(),
      sessionEndTime: null,
      updatedAt: new Date().toISOString(),
    });
    goTo(range.start);
  }, [range.start, patchSession, goTo]);

  /* ── Auto-scroll controls ─────────────────────────────────────── */
  const toggleAuto = useCallback(() => {
    if (!autoScrollOn) {
      setAutoScrollOn(true);
      setAutoPaused(false);
      patchSession({ autoScrollEnabled: true });
    } else if (autoPaused) {
      setAutoPaused(false);
    } else {
      setAutoPaused(true);
    }
  }, [autoScrollOn, autoPaused, patchSession]);

  const setSpeed = useCallback((v: number) => {
    const s = clampValue(Number.isFinite(v) ? v : DEFAULT_SCROLL_SPEED, MIN_SCROLL_SPEED, 1);
    setScrollSpeed(s);
    patchSession({ scrollSpeed: s });
  }, [patchSession]);

  /* ── Guided reading flow ─────────────────────────────────────────
     The down/up buttons always do something visible: while zoomed in they pan
     through the page, otherwise (the crisp full-screen crop has little room
     to scroll) they turn the page with a smooth vertical slide. */
  const flowAdvance = useCallback(
    (dir: 1 | -1) => {
      // Keep the current reading zoom but re-anchor to the page's top/bottom.
      const scale = viewRef.current.scale;
      const next = clampPage(page === null ? range.start : page + dir, range.start, range.end);
      if (next === page) return;
      skipResetRef.current = true;
      setFlowDir(dir === 1 ? "down" : "up");
      setPage(next);
      setGlyph(precomputedGlyph(next) ?? glyphCache.get(next) ?? null);
      setImgError(false);
      window.setTimeout(() => {
        const el = pageBoxRef.current;
        const ih = (el ? el.offsetHeight : (fit?.h ?? area?.h ?? 0)) * scale;
        const maxY = Math.max(0, (ih - (area?.h ?? 0)) / 2);
        setViewState({ scale, tx: 0, ty: dir === 1 ? -maxY : maxY }, false);
      }, 60);
    },
    [page, range.start, range.end, glyphCache, fit, area, setViewState],
  );

  /* ── Gradual walking descent/ascend ─────────────────────────────
     While reading in the fit view, the down/up arrows don't flip pages:
     they start a continuous walk — the ribbon slides page-by-page at the
     chosen speed, committing each page silently (session bookkeeping) so
     progress stays correct. Tapping again on the same arrow, tapping the
     sheet, or any other navigation stops the walk on the current page. */
  /* ── Continuous scroll ───────────────────────────────────
     The descend arrows used to roll a two-slot ribbon page by page. Amr asked
     for the printed pages to run into each other instead ("ayahs under
     ayahs"), so the same arrows now open one tall scroll surface: every page
     is the full reading width and sits directly under the one before it. */
  const scrollPage = useMemo(() => {
    if (!area) return null;
    const w = Math.max(1, Math.floor(area.w));
    const scale = w / MUSHAF_IMG_W;
    const count = range.end - range.start + 1;
    const imgH = Math.round(MUSHAF_IMG_H * scale);
    const tops: number[] = [];
    const slots: { top: number; height: number; imgTop: number }[] = [];
    let y = 0;
    for (let i = 0; i < count; i += 1) {
      const p = range.start + i;
      const box = (pageBoxes as Record<string, number[]>)[String(p)];
      const inkTop = box ? box[0] : 0;
      const inkBottom = box ? box[1] : MUSHAF_IMG_H;
      const height = Math.max(1, Math.round((inkBottom - inkTop) * scale + SCROLL_GAP_PX));
      tops.push(y);
      /* The image is drawn at the reading width and pulled up so its first
         inked row sits half the gap below the slot's top edge. */
      slots.push({ top: y, height, imgTop: Math.round(SCROLL_GAP_PX / 2 - inkTop * scale) });
      y += height;
    }
    return { w, scale, count, total: y, tops, slots, imgH };
  }, [area, range.start, range.end]);

  /* Land on the reading page once, when the surface opens. The anchor lives in
     a ref so a committed page, a toast or a re-measured stage never pulls the
     reader back to the top. */
  useEffect(() => {
    if (!scrollMode || !scrollPage) return;
    const el = scrollRef.current;
    if (!el) return;
    if (!scrollAnchored.current) {
      scrollAnchored.current = true;
      const want = scrollAnchor.current ?? pageRef.current ?? range.start;
      scrollAnchor.current = null;
      const resumeAt = resumeScrollTop.current;
      resumeScrollTop.current = null;
      el.scrollTop =
        resumeAt !== null ? resumeAt : Math.max(0, scrollPage.tops[want - range.start] ?? 0);
    }
    const idx = Math.max(0, (pageRef.current ?? range.start) - range.start);
    const first = clampPage(range.start + idx - SCROLL_KEEP_BEFORE, range.start, range.end);
    const last = clampPage(range.start + idx + SCROLL_KEEP_AFTER, range.start, range.end);
    setScrollWin({ first, last });
    /* eslint-disable-next-line react-hooks/exhaustive-deps -- the anchor is the
       page the scroll opened on; committed pages must not re-anchor it. */
  }, [scrollMode, scrollPage, range.start, range.end]);

  /* Scrolling is the navigation: the page whose top is under the reader's eye
     becomes the current page (silently, so no page-turn pill), and the mounted
     window follows it. */
  const onScrollSurface = useCallback(() => {
    const el = scrollRef.current;
    if (!el || !scrollPage) return;
    const eye = el.scrollTop + el.clientHeight * 0.35;
    /* Slots have different heights now, so the page under the reader is found
       by binary search over the slot offsets. */
    let lo = 0;
    let hi = scrollPage.tops.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (scrollPage.tops[mid] <= eye) lo = mid;
      else hi = mid - 1;
    }
    const cur = clampPage(range.start + lo, range.start, range.end);
    const first = clampPage(cur - SCROLL_KEEP_BEFORE, range.start, range.end);
    const last = clampPage(cur + SCROLL_KEEP_AFTER, range.start, range.end);
    setScrollWin((prev) =>
      prev && prev.first === first && prev.last === last ? prev : { first, last },
    );
    if (cur !== pageRef.current) goTo(cur, undefined, true);
  }, [scrollPage, range.start, range.end, goTo]);

  const clearScrollLongPress = useCallback(() => {
    if (scrollLongPress.current !== null) {
      window.clearTimeout(scrollLongPress.current);
      scrollLongPress.current = null;
    }
  }, []);
  useEffect(() => clearScrollLongPress, [clearScrollLongPress]);

  /* One touch: a tap toggles the tools exactly like the single page, a hold
     opens the ayah list of the page in view, and any touch pauses the
     hands-free descent. */
  const stopAutoScroll = useCallback(() => {
    if (autoRaf.current) {
      window.cancelAnimationFrame(autoRaf.current);
      autoRaf.current = 0;
    }
    setScrollAuto(false);
  }, []);

  const onScrollTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if (autoRaf.current) stopAutoScroll();
      clearScrollLongPress();
      const t = e.touches[0];
      scrollTouch.current = t ? { x: t.clientX, y: t.clientY, moved: false } : null;
      if (!t) return;
      scrollLongPress.current = window.setTimeout(() => {
        scrollLongPress.current = null;
        scrollTouch.current = null;
        setAyahsOpen(true);
      }, LONG_PRESS_MS);
    },
    [scrollAuto, clearScrollLongPress, stopAutoScroll],
  );

  const onScrollTouchMove = useCallback(
    (e: React.TouchEvent) => {
      const s0 = scrollTouch.current;
      const t = e.touches[0];
      if (!s0 || !t) return;
      if (Math.hypot(t.clientX - s0.x, t.clientY - s0.y) > TAP_SLOP_PX) {
        s0.moved = true;
        clearScrollLongPress();
      }
    },
    [clearScrollLongPress],
  );

  const onScrollTouchEnd = useCallback(() => {
    const s0 = scrollTouch.current;
    scrollTouch.current = null;
    clearScrollLongPress();
    if (!s0 || s0.moved) return;
    if (chrome) hideChrome();
    else showChrome();
  }, [chrome, hideChrome, showChrome, clearScrollLongPress]);

  /* Hands-free descent: the surface glides at the chosen speed, so the old
     descent still reads itself — it just does it smoothly instead of a page per
     step. The loop lives in refs, not in an effect: a re-render (a toast, the
     chrome timer, a committed page) must never restart or reset the glide. */
  const autoLast = useRef(0);
  const autoPos = useRef(0);
  const speedRef = useRef(scrollSpeed);
  useEffect(() => {
    speedRef.current = scrollSpeed;
  }, [scrollSpeed]);

  const startAutoScroll = useCallback(() => {
    if (autoRaf.current) return;
    const step = () => {
      autoRaf.current = 0;
      const el = scrollRef.current;
      if (!el) return;
      const count = Math.max(1, range.end - range.start + 1);
      const pageH = el.scrollHeight / count;
      /* Average slot height: the pages are trimmed to their ink, so they are
         not all the same height any more. */
      const pxPerSec =
        (pageH / WALK_PAGE_SECONDS_AT_MAX) * Math.max(MIN_SCROLL_SPEED, speedRef.current);
      const max = el.scrollHeight - el.clientHeight;
      const now = performance.now();
      const dt = Math.min(0.06, Math.max(0, (now - autoLast.current) / 1000));
      autoLast.current = now;
      if (max <= 0 || el.scrollTop >= max - 0.5) {
        stopAutoScroll();
        showToast(t("mushaf.flowEnd"));
        return;
      }
      /* Carry the position as a float: a scroll container snaps scrollTop to
         whole pixels, so adding a fraction each frame would round back to the
         same place and the page would never move. */
      autoPos.current = Math.min(max, Math.max(el.scrollTop, autoPos.current) + pxPerSec * dt);
      el.scrollTop = autoPos.current;
      autoRaf.current = window.requestAnimationFrame(step);
    };
    autoLast.current = performance.now();
    autoPos.current = scrollRef.current ? scrollRef.current.scrollTop : 0;
    autoRaf.current = window.requestAnimationFrame(step);
    setScrollAuto(true);
  }, [range.start, range.end, showToast, t, stopAutoScroll]);

  /* Leaving the reader must not leave the glide running. */
  useEffect(() => () => {
    if (autoRaf.current) window.cancelAnimationFrame(autoRaf.current);
  }, []);

  const startWalk = useCallback(
    (dir: 1 | -1) => {
      if (page === null || !area) return;
      if (walkDir === dir) {
        endWalk();
        return;
      }
      if (dir === 1 && page >= range.end) {
        showToast(t("mushaf.flowEnd"));
        return;
      }
      if (dir === -1 && page <= range.start) {
        showToast(t("mushaf.flowStart"));
        return;
      }
      /* Opening upward lands one page earlier, so the press shows the text
         just before where the reader was. */
      const at = dir === 1 ? page : Math.max(range.start, page - 1);
      if (at !== page) goTo(at, undefined, true);
      scrollAnchor.current = at;
      scrollAnchored.current = false;
      patchSessionRef.current?.({ scrollOpen: true });
      setScrollWin(null);
      setScrollMode(true);
      setWalkDir(dir);
      /* Down = hands-free descent at the saved speed; up = free scrolling. */
      if (dir === 1) startAutoScroll();
      showToast(t("mushaf.scrollModeHint"));
    },
    [page, area, walkDir, range.start, range.end, showToast, t, endWalk, goTo],
  );

  useEffect(() => {
    startWalkRef.current = startWalk;
  }, [startWalk]);

  const flowDown = useCallback(() => {
    if (page === null || !area) return;
    // Keep the auto timer running while flipping manually: the walk advances
    // one page now, the timer keeps turning the rest of the ward.
    if (viewRef.current.scale > 1.1) {
      flowAdvance(1);
      return;
    }
    startWalk(1);
  }, [page, area, flowAdvance, startWalk]);

  const flowUp = useCallback(() => {
    if (page === null || !area) return;
    if (viewRef.current.scale > 1.1) {
      flowAdvance(-1);
      return;
    }
    startWalk(-1);
  }, [page, area, flowAdvance, startWalk]);

  /* ── Custom ward range (Ward Setup) ───────────────────────────── */
  const applyWardSetup = useCallback(() => {
    const metaPages = quran.meta?.pages ?? 604;
    const from = Math.max(1, Math.min(metaPages, Number.parseInt(setupFrom, 10) || range.start));
    // A one-page ward is valid: `to` may equal `from`.
    const to = Math.max(from, Math.min(metaPages, Number.parseInt(setupTo, 10) || range.end));
    const start = from;
    const end = to;
    setCustomRange({ start, end });
    setAutoPaused(true);
    setSetupOpen(false);
    setCelebration(false);
    patchSession({
      startPage: start,
      endPage: end,
      totalPages: end - start + 1,
      lastReadPage: start,
      highestPageReached: start,
      recordedPages: [],
      completedPages: 0,
      completed: false,
      readAgain: false,
      resumeDismissed: false,
      sessionEndTime: null,
      updatedAt: new Date().toISOString(),
    });
    goTo(start);
    showToast(t("mushaf.wardSetupApplied"));
  }, [
    setupFrom,
    setupTo,
    range.start,
    range.end,
    quran.meta,
    patchSession,
    goTo,
    showToast,
    t,
  ]);

  const saveBookmark = useCallback(() => {
    if (page === null) return;
    const list = [page, ...(sessionRef.current.bookmarks ?? []).filter((b) => b !== page)].slice(
      0,
      20,
    );
    patchSession({ bookmark: page, bookmarks: list });
    showToast(t(isQuranMode ? "mushaf.quranBookmarkSaved" : "mushaf.savedPage"));
    tryVibrate(25);
  }, [page, patchSession, showToast, t, isQuranMode]);

  const switchTheme = useCallback(
    (id: MushafThemeId) => {
      setMushafTheme(id);
      saveMushafTheme(id);
      showToast(t("mushaf.themeChanged"));
      tryVibrate(20);
    },
    [showToast, t],
  );

  const removeBookmark = useCallback(
    (b: number) => {
      const list = (sessionRef.current.bookmarks ?? []).filter((x) => x !== b);
      patchSession({
        bookmarks: list,
        bookmark:
          sessionRef.current.bookmark === b ? (list[0] ?? null) : sessionRef.current.bookmark,
      });
      showToast(t("mushaf.bookmarkRemoved"));
      tryVibrate(15);
    },
    [patchSession, showToast, t],
  );

  const bookmarkRows = useMemo(() => {
    const dataset = quran.dataset;
    const meta = quran.meta;
    if (!dataset || !meta) return [];
    return (session.bookmarks ?? []).map((b) => ({
      page: b,
      info: pageInfo(dataset, meta, clampPage(b, 1, 604)),
    }));
  }, [session.bookmarks, quran.dataset, quran.meta]);

  /* One-tap bookmark of the page on screen (round 28): saves it when absent,
     removes it when already saved. The list is the session's bookmarks, which
     the Library lists under the saved tab. */
  const pageMarked = page !== null && (session.bookmarks ?? []).includes(page);
  const toggleBookmark = useCallback(() => {
    if (page === null) return;
    if ((sessionRef.current.bookmarks ?? []).includes(page)) removeBookmark(page);
    else saveBookmark();
  }, [page, removeBookmark, saveBookmark]);

  /* Session elapsed time label, derived from the open-timestamp snapshot. */
  const elapsedLabel = useMemo(() => {
    if (!infoOpen || !infoOpenedAt) return "";
    const ms = Math.max(0, infoOpenedAt - new Date(session.sessionStartTime).getTime());
    if (!Number.isFinite(ms)) return "";
    const m = Math.floor(ms / 60000);
    const h = Math.floor(m / 60);
    return h > 0
      ? t("mushaf.duration", { h: String(h), m: String(m % 60) })
      : t("mushaf.minutes", { m: String(Math.max(m, 1)) });
  }, [infoOpen, infoOpenedAt, session.sessionStartTime, t]);

  const jumpTo = useCallback(
    (raw: string) => {
      const n = Number.parseInt(raw, 10);
      if (Number.isFinite(n)) {
        setJumpOpen(false);
        goTo(n);
      }
    },
    [goTo],
  );

  /* ── Page recitation (streams the current page from the saved reciter) ── */
  const audio = useAudioPlayer();

  /* The tap map, held in state so the highlight below re-renders when it lands. */
  /* Which printed ayah to light up: the one whose sheet is open, otherwise the
     one being recited right now if it sits on this page. The recitation already
     turns pages to follow along; this makes the ayah it is on visible. */
  const recitedRef =
    audio.currentSurah && audio.currentTrack?.ayah !== undefined
      ? `${audio.currentSurah.number}:${audio.currentTrack.ayah}`
      : null;
  /* The ayah saved with the session, shown again when he reopens the page he
     stopped on (the resume card and a plain reopen both land here). */
  const sessionAyahRef =
    page !== null && session.lastAyahPage === page ? session.lastAyah : null;
  const highlightRef =
    tapAyah ??
    (recitedRef && pageAyahRefs.includes(recitedRef) ? recitedRef : null) ??
    (lastAyah && lastAyah.page === page && pageAyahRefs.includes(lastAyah.ref)
      ? lastAyah.ref
      : null) ??
    (sessionAyahRef && pageAyahRefs.includes(sessionAyahRef) ? sessionAyahRef : null);
  /* Header position: the exact ayah the app means (the lit one), with its own
     surah; otherwise the page's ayah range, naming both surahs when the page
     crosses from one to the next. */
  const headerPos = useMemo(() => {
    if (page === null || !quran.dataset || !quran.meta) return null;
    const list = pageAyahs(quran.dataset, quran.meta, page);
    if (list.length === 0) return null;
    if (highlightRef) {
      const [sn, an] = highlightRef.split(":").map(Number);
      const hit = list.find((a) => a.chapterId === sn && a.verseNumber === an);
      if (hit) return { name: hit.chapterName, ayah: String(an), range: null as string | null };
    }
    const first = list[0];
    const last = list[list.length - 1];
    const name =
      first.chapterId === last.chapterId
        ? first.chapterName
        : `${first.chapterName} • ${last.chapterName}`;
    return {
      name,
      ayah: null as string | null,
      range: `${first.verseNumber}–${last.verseNumber}`,
    };
  }, [quran, page, highlightRef]);

  const highlightRects = useMemo(
    () => rectsFor(ayahMap, page, highlightRef),
    [ayahMap, page, highlightRef],
  );

  /* Autoplay once the requested track is ready (set by handleListen). */
  useEffect(() => {
    if (audio.error) {
      pendingPlayRef.current = false;
      return;
    }
    if (pendingPlayRef.current && audio.currentTrack) {
      pendingPlayRef.current = false;
      audio.actions.play();
    }
  }, [audio.error, audio.currentTrack, audio.actions]);

  /* Pending listen request waiting for a reciter to be picked. */
  const pendingListenRef = useRef<{ surah: number; ayah: number } | null>(null);
  useEffect(() => {
    const p = pendingListenRef.current;
    if (p && audio.currentReciter) {
      pendingListenRef.current = null;
      pendingPlayRef.current = true;
      void audio.actions.loadSurah(p.surah, p.ayah);
    }
  }, [audio.currentReciter, audio.actions]);

  /* Jump to the printed page of the currently recited ayah (follow along). */
  const followReciting = useCallback(() => {
    if (
      !quran.dataset ||
      !quran.meta ||
      !audio.currentSurah ||
      audio.currentTrack?.ayah === undefined
    )
      return;
    setFollowAudio(true);
    const gid = getGlobalId(
      audio.currentSurah.number,
      audio.currentTrack.ayah,
      quran.dataset.chapters,
    );
    if (gid === null) return;
    const p = quran.meta.pageByAyah[gid - 1];
    if (p !== undefined) goTo(p);
  }, [quran.dataset, quran.meta, audio.currentSurah, audio.currentTrack, goTo]);

  /* Auto-follow: whenever the recited ayah advances to another printed page
     while audio plays, turn the page automatically (unless the user paused
     following with a manual swipe or the toggle). */
  const recitedKey = audio.currentSurah
    ? `${audio.currentSurah.number}:${audio.currentTrack?.ayah ?? ""}`
    : "";
  useEffect(() => {
    if (!followAudio) return;
    if (!audio.player.isPlaying) return;
    if (!quran.dataset || !quran.meta || !audio.currentSurah) return;
    const ayah = audio.currentTrack?.ayah;
    if (ayah === undefined || ayah === null) return;
    const gid = getGlobalId(audio.currentSurah.number, ayah, quran.dataset.chapters);
    if (gid === null) return;
    const p = quran.meta.pageByAyah[gid - 1];
    if (p === undefined || p === page) return;
    // Deferred a frame: lets the highlight paint first and keeps the page
    // turn out of the synchronous effect body. A zoomed-in reader keeps its
    // zoom across the turn (the pan is re-anchored on the new ayah below).
    const raf = requestAnimationFrame(() =>
      goTo(p, undefined, false, null, viewRef.current.scale > 1.02),
    );
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recitedKey, followAudio, audio.player.isPlaying]);

  /* The explanation video for the surah printed on this page (null when this
     surah has no verified entry). */
  const pageSurahVideo = useMemo(() => {
    if (page === null || !quran.dataset || !quran.meta) return null;
    const first = pageAyahs(quran.dataset, quran.meta, page)[0];
    return first ? videoForSurah(first.chapterId) : null;
  }, [page, quran.dataset, quran.meta]);

  /* The recited ayah's own rectangles on this page (never the open sheet's). */
  const recitedRects = useMemo(
    () =>
      recitedRef && pageAyahRefs.includes(recitedRef)
        ? rectsFor(ayahMap, page, recitedRef)
        : [],
    [ayahMap, page, recitedRef, pageAyahRefs],
  );

  /* Page playback readout: how far the recitation has reached on the open
     page. Null unless the recited ayah is printed here. */
  const pageVersePos = useMemo(() => {
    if (page === null || !quran.dataset || !quran.meta) return null;
    if (!recitedRef) return null;
    const list = pageAyahs(quran.dataset, quran.meta, page);
    const i = list.findIndex((a) => a.ref === recitedRef);
    if (i < 0) return null;
    return { index: i + 1, total: list.length };
  }, [page, quran.dataset, quran.meta, recitedRef]);

  /* Zoom-follow: at reading zoom the page is taller than the screen, so the
     ayah being recited could sit off-screen even though the page was right.
     When it leaves the comfortable band, pan the page so that ayah is back in
     the middle. Purely a view change: no page turn, no session write, and it
     does nothing at fit zoom (the whole page is visible there). */
  useEffect(() => {
    if (!followAudio) return;
    if (!audio.player.isPlaying) return;
    if (page === null || recitedRects.length === 0) return;
    const view = viewRef.current;
    if (view.scale <= 1.02) return;
    const box = pageBoxRef.current;
    if (!box || !area) return;
    const height = box.offsetHeight;
    if (height <= 0) return;
    let top = 1;
    let bottom = 0;
    for (const r of recitedRects) {
      if (r[1] < top) top = r[1];
      if (r[3] > bottom) bottom = r[3];
    }
    const mid = (top + bottom) / 2;
    const scaled = height * view.scale;
    const yInView = area.h / 2 + (mid - 0.5) * scaled + view.ty;
    if (yInView > area.h * 0.24 && yInView < area.h * 0.76) return;
    const next = clampPan({ scale: view.scale, tx: view.tx, ty: -(mid - 0.5) * scaled });
    viewRef.current = next;
    applyViewRaw(next, true);
  }, [
    recitedRects,
    followAudio,
    audio.player.isPlaying,
    page,
    area,
    fit,
    clampPan,
    applyViewRaw,
  ]);

  const handleListen = useCallback(async () => {
    if (!quran.dataset || !quran.meta || page === null) return;
    const first = pageAyahs(quran.dataset, quran.meta, page)[0];
    if (!first) return;
    // Playing the page always turns the page with the recitation; a manual
    // swipe that paused following does not silently break the next play.
    setFollowAudio(true);
    if (!audio.currentReciter) {
      pendingListenRef.current = { surah: first.chapterId, ayah: first.verseNumber };
      setReciterOpen(true);
      return;
    }
    if (
      audio.currentSurah?.number === first.chapterId &&
      audio.currentTrack?.ayah === first.verseNumber
    ) {
      audio.actions.play();
      return;
    }
    pendingPlayRef.current = true;
    await audio.actions.loadSurah(first.chapterId, first.verseNumber);
  }, [quran.dataset, quran.meta, page, audio]);

  /* Verse-level navigation inside the running surah: stay on the same page,
     jump the queue to the adjacent ayah and play from there. */
  const skipVerse = useCallback(
    (delta: number) => {
      if (!quran.dataset || !audio.currentSurah || audio.currentTrack?.ayah === undefined) return;
      const cap = audio.currentSurah.ayahCount;
      const next = Math.min(Math.max(1, audio.currentTrack.ayah + delta), cap);
      if (next === audio.currentTrack.ayah) return;
      pendingPlayRef.current = true;
      void audio.actions.loadSurah(audio.currentSurah.number, next);
    },
    [audio, quran.dataset],
  );

  const durationMs = useMemo(() => {
    if (!session.sessionEndTime) return 0;
    return Math.max(
      0,
      new Date(session.sessionEndTime).getTime() - new Date(session.sessionStartTime).getTime(),
    );
  }, [session.sessionStartTime, session.sessionEndTime]);

  const canPrev = page !== null && page > range.start;
  const canNext = page !== null && page < range.end;

  const preload = (p: number) => `/quran/pages/${clampPage(p, 1, 604)}.webp`;

      /* The quick-tools strip above the page: Amr picked the three separate
         rectangles out of four candidates, so the other shapes are gone. */
      const quickItems = [
        {
          id: "tafsir",
          label: t("mushaf.tafsir"),
          short: t("mushaf.tafsirShort"),
          icon: <Sparkles size={15} strokeWidth={2.2} />,
          active: false,
          onClick: () => setTafsirOpen(true),
        },
        ...(pageSurahVideo
          ? [
              {
                id: "video",
                label: t("quran.surahVideo"),
                short: t("mushaf.videoShort"),
                icon: <PlayCircle size={15} strokeWidth={2.2} />,
                active: false,
                onClick: () => setVideoSheetOpen(true),
              },
            ]
          : []),
        {
          id: "flow",
          label: t("mushaf.flowDown"),
          short: t("mushaf.descendShort"),
          icon:
            walkDir === 1 && scrollAuto ? (
              <Pause size={15} strokeWidth={2.4} />
            ) : (
              <ChevronDown size={15} strokeWidth={2.4} />
            ),
          active: walkDir !== null,
          onClick: () => flowDown(),
        },
        {
          id: "reciter",
          label: t("mushaf.pickReciter"),
          short: t("mushaf.reciterShort"),
          icon: <Headphones size={15} strokeWidth={2.2} />,
          active: false,
          onClick: () => setReciterOpen(true),
        },
        {
          id: "theme",
          label: t("mushaf.appearance"),
          short: t("mushaf.themeShort"),
          icon: <Palette size={15} strokeWidth={2.2} />,
          active: false,
          onClick: () => setThemeOpen(true),
        },
      ];

  return (
    <div
      ref={shellRef}
      className="mushaf-reader fixed inset-x-0 top-0 flex h-[var(--mushaf-h)] w-full flex-col overflow-hidden overscroll-contain text-ink"
      dir={locale === "ar" ? "rtl" : "ltr"}
      data-mushaf-theme={mushafTheme}
      data-skin={skin || undefined}
      /* The shell owns the whole viewport: the page area fills all of it and
         the tools float above it, so revealing or hiding them can never
         re-flow the page or move the reading spot. `100dvh` (with a `100vh`
         fallback in CSS) keeps the layout correct when Android's system bars
         come and go. */
      style={{
        transition: "background 0.28s ease",
      }}
    >
      {/* ── READER HEADER (overlay) ──────────────────────────────────────
          One centred pill carries the reading position on every state: the
          surah name on the first line and juz • hizb on the second. The back
          and close buttons fade in around it while the tools are up, so the
          pill never moves and the header never grows into a card. */}
      <header
        ref={headerRef}
        className="mushaf-bar mushaf-bar-top mushaf-bar-overlay absolute inset-x-0 top-0 z-30"
        /* While the tools are away the header is only its first row. Its
           hidden tools row used to keep the full opaque height, and that
           empty band sat on top of the first lines of the page (page 7 and
           14 lost their top line under it). */
        style={{
          paddingTop: "max(0.15rem, var(--mushaf-safe-top))",
          /* The header always keeps its full height: the band it sits in is
             reserved for it whether the tools show or not, so clamping it to
             a shorter strip when they hide would only change the bar's paint,
             never the page — and a clamp that changes with a tap is exactly
             the kind of moving part this round removes. */
          overflow: "hidden",
          /* No hairline under the heading, and no shadow edge while bare. */
          borderBottom: 0,
          boxShadow: chrome ? undefined : "none",
        }}
      >
        <div className="relative flex h-11 items-center justify-center px-2">
          {/* BARE-STATE PROGRESS — a quiet corner ring at the head of the
              page while the tools are away, so the reader sees how far they
              are without any control on screen. It gives the corner back to
              the back button when the tools open. Round 27c (Amr): every
              skin gets it, not only reveal. */}
          {(
            <div
              className={`pointer-events-none absolute inset-y-0 end-1.5 my-auto flex h-7 w-auto min-w-7 items-center justify-center gap-1 px-1 transition-opacity duration-200 ${
                chrome ? "opacity-0" : "opacity-100"
              }`}
              aria-label={t(isQuranMode ? "mushaf.quranProgress" : "mushaf.wardProgress")}
              role="img"
            >
              {/* The figure with a bar beside it, and no bar until there is
                  something to fill: the old badge squeezed an 8px number into
                  a 28px ring and read as a hole at the start of a ward. */}
              {Math.round(donePct) > 0 && (
                <span
                  className="h-1.5 w-6 overflow-hidden rounded-full"
                  style={{ background: "color-mix(in oklab, var(--mgold) 24%, transparent)" }}
                  aria-hidden
                >
                  <span
                    className="block h-full rounded-full"
                    style={{
                      width: `${Math.max(0, Math.min(100, donePct))}%`,
                      background: "var(--mgold)",
                    }}
                  />
                </span>
              )}
              {/* In the ward the figure is pages, not a percentage: a
                  25-page ward moves in 4% steps, so a reader on the first
                  page watched a 0% that could not move until the page was
                  confirmed. Quran mode keeps the percentage, which is the
                  honest unit for a whole-mushaf position. */}
              <span
                dir="ltr"
                className="text-[9.5px] font-black tabular-nums"
                style={{ color: "var(--mink)" }}
              >
                {cornerFigure}
              </span>
            </div>
          )}

          {/* BACK — visible only while the chrome is up; absolute, so the
              centred pill keeps the same position in both states. */}
          <button
            type="button"
            onClick={onBack}
            aria-hidden={!chrome}
            inert={!chrome}
            aria-label={t("ui.back")}
            className={`mushaf-bar-btn absolute inset-y-0 start-1 my-auto flex h-9 w-9 items-center justify-center rounded-full transition-opacity duration-200 ${
              chrome
                ? "pointer-events-auto opacity-100"
                : "pointer-events-none opacity-0"
            }`}
          >
            <ArrowLeft size={17} className="rtl:rotate-180" />
          </button>

          {/* POSITION PILL — always legible; tapping it opens page info. */}
          <button
            type="button"
            onClick={openInfo}
            data-position-pill
            aria-label={t(isQuranMode ? "mushaf.quranPageInfo" : "mushaf.info")}
            className="mushaf-position-pill mushaf-pill-2 mx-auto flex min-w-0 max-w-[78%] flex-col items-center justify-center text-center transition active:scale-[0.99]"
          >
            <span className="mushaf-head-name">
              {info
                ? t("mushaf.surah", { name: headerPos?.name ?? info.surah })
                : t(isQuranMode ? "mushaf.quranMode" : "mushaf.title")}
            </span>
            {info && (
              <span className="mushaf-head-meta">
                {t("mushaf.headMeta", {
                  page: fmtN(page ?? 0),
                  j: fmtN(info.juz),
                  h: fmtN(info.hizb),
                })
                  .split(" | ")
                  .map((part, i) => (
                    <span key={i} className="mushaf-head-part">
                      {i > 0 && <i className="mushaf-head-bar" aria-hidden />}
                      {part}
                    </span>
                  ))}
              </span>
            )}
          </button>

          {/* BOOKMARK — a stacked-bookmark mark at the start edge (Amr,
              1.5.27). It sits just inside the back button while the tools
              are up. */}
          <button
            type="button"
            onClick={toggleBookmark}
            aria-label={t(pageMarked ? "mushaf.bookmarkRemove" : "mushaf.bookmark")}
            aria-pressed={pageMarked}
            data-head-bookmark
            data-chrome={chrome || undefined}
            className="mushaf-head-bookmark"
          >
            <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
              <path d="M8 3h9a2 2 0 0 1 2 2v13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.55" />
              <path d="M5 6h9a2 2 0 0 1 2 2v13l-6.5-4L3 21V8a2 2 0 0 1 2-2z" fill="currentColor" fillOpacity={pageMarked ? 1 : 0.35} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
            </svg>
          </button>

          {/* CLOSE — puts the tools away without leaving the reader. */}
          <button
            type="button"
            onClick={hideChrome}
            aria-hidden={!chrome}
            inert={!chrome}
            aria-label={t("ui.close")}
            className={`mushaf-bar-btn absolute inset-y-0 end-1 my-auto flex h-9 w-9 items-center justify-center rounded-full transition-opacity duration-200 ${
              chrome
                ? "pointer-events-auto opacity-100"
                : "pointer-events-none opacity-0"
            }`}
          >
            <X size={16} />
          </button>
        </div>

        {/* QUICK TOOLS — the actions a reader reaches for most, one tap away
            on the top edge. Amr picked the separate rectangles and asked for
            five smaller ones (tafsir, video, descend, plus his two picks:
            reciter and page color). */}
        {(
          <div
            className={`mb-0.5 grid grid-flow-col auto-cols-max items-stretch justify-center gap-1 px-2 transition-[opacity,transform] duration-200 ${chrome ? "pointer-events-auto translate-y-0 opacity-100" : "pointer-events-none -translate-y-2 opacity-0"}`}
            aria-hidden={!chrome}
            inert={!chrome}
            data-quick-tools
          >
            {/* eslint-disable-next-line react-hooks/refs -- the descend
                handler runs on tap only; nothing reads a ref while rendering. */}
            {quickItems.map((it) => (
              <button
                key={it.id}
                type="button"
                onClick={it.onClick}
                aria-label={it.label}
                aria-pressed={it.active || undefined}
                className={`flex h-6 min-w-0 items-center justify-center gap-1 rounded-[8px] px-1 transition active:scale-[0.97] ${it.active ? "ring-1" : ""}`}
                style={{
                  background: it.active
                    ? "color-mix(in oklab, var(--mgold) 26%, var(--mpaper-top))"
                    : "color-mix(in oklab, var(--mpaper-top) 90%, white)",
                  border: `1px solid color-mix(in oklab, var(--mgold) ${it.active ? "70%" : "32%"}, transparent)`,
                  boxShadow:
                    "0 8px 18px -16px color-mix(in oklab, var(--mink) 60%, transparent)",
                  color: "var(--mink)",
                }}
              >
                {it.icon}
                <span
                  className="whitespace-nowrap text-[11px] font-bold"
                  style={{ color: "var(--mink)" }}
                >
                  {it.short}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* SCROLL SPEED — visible choices for the descend button (round 41);
            shown while the continuous scroll is open (Amr, 1.5.22), where a
            press sets the hands-free pace. */}
        {scrollMode && (
        <div
          className={`mb-1 flex items-center gap-1 px-3 transition-[opacity,transform] duration-200 ${chrome ? "pointer-events-auto translate-y-0 opacity-100" : "pointer-events-none -translate-y-2 opacity-0"}`}
          aria-hidden={!chrome}
          inert={!chrome}
          data-speed-row
        >
          <span
            className="flex shrink-0 items-center px-1 text-[11px] font-black"
            style={{ color: "var(--mink)" }}
          >
            {t("mushaf.speedRowLabel")}
          </span>
          {AUTO_SPEEDS.map(({ level, value }) => {
            const on = Math.abs(scrollSpeed - value) < 0.01;
            return (
              <button
                key={level}
                type="button"
                aria-pressed={on}
                aria-label={`${t("mushaf.speedTitle")} ${level}`}
                onClick={() => {
                  setSpeed(value);
                  speedRef.current = value;
                  startAutoScroll();
                }}
                className="flex h-6 flex-1 items-center justify-center rounded-[8px] text-[11px] font-black leading-none transition active:scale-[0.97]"
                style={{
                  background: on
                    ? "color-mix(in oklab, var(--mgold) 26%, var(--mpaper-top))"
                    : "color-mix(in oklab, var(--mpaper-top) 90%, white)",
                  border: `1px solid color-mix(in oklab, var(--mgold) ${on ? "70%" : "32%"}, transparent)`,
                  color: "var(--mink)",
                }}
              >
                {String(level)}
              </button>
            );
          })}
        </div>
        )}

      </header>

      {/* PAGE AREA — the whole screen: the paper is centred in all of it and
          the tools float on top, so the reading position never depends on
          whether they are showing. */}
      <main
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden overscroll-contain"
        style={{
          paddingTop: "var(--mushaf-bar-top-h, 0px)",
          paddingBottom: "var(--mushaf-bar-bot-h, 0px)",
        }}
      >
        {loading ? (
          <div className="mushaf-stage relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
            <div
              className="h-1/2 w-[70%] animate-pulse rounded-[6px]"
              style={{ background: "rgba(242,239,228,0.08)" }}
              aria-hidden
            />
          </div>
        ) : scrollMode && scrollPage ? (
          /* Continuous scroll: pages one under another, the whole ward sized
             once, only the pages around the reader mounted. */
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <div
              ref={scrollRef}
              onScroll={onScrollSurface}
              onTouchStart={onScrollTouchStart}
              onTouchMove={onScrollTouchMove}
              onTouchEnd={onScrollTouchEnd}
              onTouchCancel={onScrollTouchEnd}
              data-scroll-surface
              className="h-full w-full overflow-y-auto overscroll-contain"
            >
              <div className="relative w-full" style={{ height: scrollPage.total }}>
                {Array.from(
                  {
                    length: Math.max(
                      0,
                      (scrollWin?.last ?? range.start) - (scrollWin?.first ?? range.start) + 1,
                    ),
                  },
                  (_, i) => (scrollWin?.first ?? range.start) + i,
                ).map((p) => {
                  const slot = scrollPage.slots[p - range.start];
                  if (!slot) return null;
                  return (
                    <div
                      key={p}
                      data-scroll-page={p}
                      className="absolute left-0 w-full overflow-hidden"
                      style={{ top: slot.top, height: slot.height }}
                    >
                      <Image
                        src={`/quran/pages/${p}.webp`}
                        alt=""
                        width={MUSHAF_IMG_W}
                        height={MUSHAF_IMG_H}
                        unoptimized
                        draggable={false}
                        decoding="async"
                        className="mushaf-glyphs pointer-events-none block select-none"
                        style={{
                          width: scrollPage.w,
                          height: scrollPage.imgH,
                          marginTop: slot.imgTop,
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div
            ref={areaCb}
            onTouchStart={onTouchStart}
            onTouchMove={onTouchMove}
            onTouchEnd={onTouchEnd}
            onTouchCancel={onTouchCancel}
            onWheel={onWheel}
            className="mushaf-stage relative flex min-h-0 min-w-0 flex-1 touch-none items-center justify-center overflow-hidden"
            data-page-top={pageIsShort ? "" : undefined}
            /* The gold frame hugs the page by about 3 mm on all four sides
               (Amr, 1.5.21), so it never reaches the ayahs. */
            style={
              fit && glyph && !isDarkMushafTheme(mushafTheme) && fitMode !== "page" && fitMode !== "full"
                ? ({
                    /* frame = ink box + 2 mm each side + its own 1px border;
                       the halo the fit keeps around the ink is taken off so
                       the gap is measured to the ink itself. */
                    "--mframe-w": `${fit.w - 2 * GLYPH_HALO_X * (fit.imgW / PAGE_W) + 2 * FRAME_GAP_PX + 2}px`,
                    "--mframe-h": `${fit.h - 2 * GLYPH_HALO_Y * (fit.imgH / PAGE_H) + 2 * FRAME_GAP_PX + 2}px`,
                    ...(pageIsShort ? { "--mframe-top": `${PAGE_TOP_PAD + fit.h / 2}px` } : null),
                  } as CSSProperties)
                : undefined
            }
          >
            {canPrev && (
              <Image
                src={preload(page - 1)}
                alt=""
                width={1}
                height={1}
                unoptimized
                draggable={false}
                fetchPriority="low"
                aria-hidden
                className="pointer-events-none absolute h-px w-px opacity-0"
              />
            )}
            {canNext && (
              <Image
                src={preload(page + 1)}
                alt=""
                width={1}
                height={1}
                unoptimized
                draggable={false}
                fetchPriority="low"
                aria-hidden
                className="pointer-events-none absolute h-px w-px opacity-0"
              />
            )}

            <div
              key={page}
              ref={pageBoxRef}
              className={`${
                flowDir === "down"
                  ? "animate-page-rise"
                  : flowDir === "up"
                    ? "animate-page-drop"
                    : forwardNav === (locale === "ar")
                      ? "animate-page-in-rev"
                      : "animate-page-in"
              } pointer-events-none relative overflow-hidden`}
              style={{
                ...(fit
                  ? {
                      width: fit.w,
                      height: fit.h,
                    }
                  : {
                      // Fallback only the first moment before `area` is measured.
                      width: "min(100vw, 62dvh)",
                      aspectRatio: "1024 / 1656",
                      maxHeight: "100%",
                    }),
                willChange: "transform",
                ...(pageIsShort ? { alignSelf: "flex-start", marginTop: PAGE_TOP_PAD } : null),
              }}
            >
              {imgError ? (
                <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-8 text-center">
                  {/* These colours were fixed to the ivory sheet, so on the
                      night, black and charcoal sheets the message was dark
                      brown on dark brown — unreadable exactly when the reader
                      needs it. */}
                  <p className="text-sm font-black text-ink">
                    {t("mushaf.pageLoadError")}
                  </p>
                  <p className="text-xs font-bold text-ink/70">
                    {t("mushaf.pageNumber", { page: String(page) })}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setImgError(false);
                      setImgRetryKey((k) => k + 1);
                    }}
                    className="mt-1 flex h-11 items-center gap-2 rounded-2xl bg-gold px-6 text-sm font-black text-primary-deep transition active:scale-[0.98]"
                  >
                    {t("quran.retry")}
                  </button>
                </div>
              ) : (
                <>
                  {!pageReady && (
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2">
                      <span className="h-6 w-6 animate-spin rounded-full border-2 border-line border-t-gold-strong" />
                      <p className="text-[11px] font-bold text-muted">
                        {t("mushaf.pageLoading")}
                      </p>
                    </div>
                  )}
                <Image
                  key={imgRetryKey}
                  ref={pageImgRef}
                  width={1024}
                  height={1656}
                  unoptimized
                  onLoad={(e) => {
                    setImgLoadedPage(page);
                    measureGlyphRow(page, e.currentTarget);
                    applyViewRaw(viewRef.current, false);
                  }}
                  onError={() => setImgError(true)}
                  src={`/quran/pages/${page}.webp`}
                  alt=""
                  draggable={false}
                  decoding="async"
                  fetchPriority="high"
                  className="mushaf-glyphs pointer-events-none select-none"
                  style={
                    fit
                      ? {
                          position: "absolute",
                          left: fit.placeLeft,
                          top: fit.placeTop,
                          width: fit.imgW,
                          height: fit.imgH,
                          maxWidth: "none",
                          maxHeight: "none",
                        }
                      : { maxWidth: "100%", maxHeight: "100%" }
                  }
                />
                </>
              )}
              {/* The printed ayah the app means right now: the one whose sheet
                  is open, or the one being recited on this page. */}
              {fit && highlightRects.length > 0 && (
                <div
                  className="pointer-events-none absolute z-[1]"
                  style={{
                    left: fit.placeLeft,
                    top: fit.placeTop,
                    width: fit.imgW,
                    height: fit.imgH,
                  }}
                  aria-hidden
                >
                  {highlightRects.map((r, i) => {
                    /* The band spans the ayah's whole width on this printed
                       line, and its height is a share of the line's own ink
                       height measured in screen pixels (highlightStyle.ts):
                       the printed line is what stays constant, so the band
                       keeps the same weight on every screen size. */
                    const lineTop = r[1] * fit.imgH;
                    const lineH = (r[3] - r[1]) * fit.imgH;
                    const h = bandPx(lineH);
                    return (
                      <span
                        key={i}
                        className="absolute pointer-events-none"
                        style={{
                          left: `${r[0] * 100}%`,
                          top: lineTop + lineH / 2 - h / 2,
                          width: `${(r[2] - r[0]) * 100}%`,
                          height: h,
                          borderRadius: HIGHLIGHT_RADIUS_PX,
                          background: HIGHLIGHT_FILL,
                          opacity: bandOpacity(),
                        }}
                      />
                    );
                  })}
                </div>
              )}
            </div>

          </div>
        )}

        {/* page-done flash */}
        {doneFlash && !celebration && (
          <div className="pointer-events-none absolute inset-x-0 top-4 z-20 flex justify-center">
            <div className="animate-check-pop flex items-center gap-2 rounded-full bg-gold px-5 py-2.5 text-sm font-black text-primary-deep shadow-[0_18px_44px_-16px_rgba(177,138,62,0.8)]">
              <Check size={18} strokeWidth={3.5} />
              {t("mushaf.pageDone")}
            </div>
          </div>
        )}
        {doneFlash && !celebration && (
          <div className="pointer-events-none absolute left-1/2 top-16 z-20 -translate-x-1/2 text-gold">
            <Check size={30} strokeWidth={3} className="animate-float-up" />
          </div>
        )}

        {/* PAGE NUMBER — the calm printed-mushaf mark at the foot of the sheet.
            Always visible (the reader no longer hides it behind the footer):
            while the tools are up it sits just above the measured footer band,
            while they are away it rests in the safe bottom margin. Tapping it
            opens the jump sheet. The framed pill keeps it legible on every
            theme and it can never cover a verse. */}
        {page !== null && !celebration && (
          <div
            className={`pointer-events-none absolute inset-x-0 z-20 flex justify-center transition-opacity duration-200 ${
              chrome ? "opacity-0" : "opacity-100"
            }`}
            style={{
              bottom: chrome
                ? "calc(var(--mushaf-bar-bot-h, 0px) + 0.35rem)"
                : "max(1.5rem, calc(var(--mushaf-safe-bottom, 0px) + 1.1rem))",
            }}
          >
            <button
              type="button"
              key={page}
              onClick={() => {
                setJumpValue(String(page));
                setJumpOpen(true);
              }}
              data-page-number
              aria-label={t("mushaf.pageNumber", { page: String(page) })}
              className="mushaf-page-number animate-scale-in pointer-events-auto font-quran text-[14px] font-bold tabular-nums"
            >
              {String(page)}
            </button>
          </div>
        )}

        {/* Page playback readout: one calm pill above the page number while the
            page is being recited, with the verse position and whether the page
            will turn on its own. */}
        {page !== null && !celebration && audio.player.isPlaying && pageVersePos && (
          <div
            className="pointer-events-none absolute inset-x-0 z-20 flex justify-center"
            style={{
              bottom: chrome
                ? "calc(var(--mushaf-bar-bot-h, 0px) + 2.5rem)"
                : "max(3.9rem, calc(var(--mushaf-safe-bottom, 0px) + 3.4rem))",
            }}
          >
            <span
              data-page-playing
              className="animate-fade-in flex items-center gap-1.5 rounded-full bg-gold-soft px-3 py-1 text-[10.5px] font-black tabular-nums text-gold-strong ring-1 ring-gold/30"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-gold" />
              {t("mushaf.playingPage")}
              <span className="font-bold text-ink/70">
                · {t("mushaf.verseOfPage", {
                  i: toArabicIndic(pageVersePos.index),
                  n: toArabicIndic(pageVersePos.total),
                })}
              </span>
              {followAudio && (
                <span className="font-bold text-ink/70">· {t("mushaf.autoTurn")}</span>
              )}
            </span>
          </div>
        )}

        {/* A paused auto-scroll needs one calm way back. This is a single small
            pill in the reserved foot band — not a second transport row — and it
            only appears while a scroll is explicitly paused. */}
        {false && autoPaused && !celebration && page !== null && !isQuranMode && null}

        {/* bookmark toast */}
        {toastMsg && !celebration && (
          <div className="pointer-events-none absolute inset-x-0 bottom-24 z-20 flex justify-center">
            <span className="animate-fade-in flex items-center rounded-full bg-gold px-4 py-1.5 text-xs font-black text-primary-deep shadow-lg">
              <Bookmark size={11} className="ml-1 inline rtl:mr-1" strokeWidth={3} />
              {toastMsg}
            </span>
          </div>
        )}

        {/* auto-scroll + guided-reading controls live in the footer now, so
            nothing floats over the mushaf text while reading. */}

        {/* page recitation state lives in the audio engine + tap-revealed
            toolbar only — nothing floats over the mushaf text while reading. */}
        <ReciterSheet open={reciterOpen} onClose={() => setReciterOpen(false)} />
        <TadabburSheet
          open={tafsirOpen}
          onClose={() => setTafsirOpen(false)}
          quran={quran}
          onOpenAyah={handleOpenAyah}
        />
        <PageAyahsSheet
          open={ayahsOpen}
          onClose={() => setAyahsOpen(false)}
          quran={quran}
          page={page}
          onOpenAyah={handleOpenAyah}
        />
        {/* The ayah a single tap landed on: this one ayah alone, with its
            meanings and tafsir. Never a list, never a guess. */}
        <AyahActionsSheet
          quran={quran}
          ayahRef={tapAyah}
          onClose={() => setTapAyah(null)}
          onOpenAyah={handleOpenAyah}
          onPrev={canStepPrev ? () => stepAyah(-1) : undefined}
          onNext={canStepNext ? () => stepAyah(1) : undefined}
        />

        {/* completion screen — covers the whole reader, bars included, so the
            moment of finishing reads as one screen and not a card floating
            between two toolbars. */}
        {celebration && (
          <div className="fixed inset-0 z-40 flex items-center justify-center overflow-y-auto bg-[#0c1f17]/92 p-4 backdrop-blur-[2px]">
            <div className="animate-scale-in-soft w-full max-w-sm rounded-3xl border border-gold/40 bg-surface p-6 text-center shadow-2xl">
              <div className="mx-auto flex flex-col items-center">
                <ProgressRing
                  percent={100}
                  size={92}
                  stroke={8}
                  track="rgba(202,168,100,0.2)"
                  bar={GOLD}
                  animated
                  label={() => (
                    <span className="text-[10px] font-black text-gold-strong">100%</span>
                  )}
                />
              </div>
              <p className="mt-4 text-xl font-black">{t("mushaf.completionTitle")}</p>
              <p className="mt-1 text-xs font-bold text-muted">{t("mushaf.completionSub")}</p>
              <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-gold-soft px-4 py-1.5 text-xs font-black text-gold-strong">
                <Check size={14} strokeWidth={3.5} />
                {t("mushaf.compPages", { total: String(rangeTotal) })}
              </div>

              <div className="mt-5 space-y-2.5 rounded-2xl bg-surface-soft p-3.5 text-left">
                {session.projectName && (
                  <div className="flex items-center justify-between gap-3 text-xs font-bold">
                    <span className="text-muted">{t("mushaf.compProject")}</span>
                    <span className="font-black text-ink">{session.projectName}</span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3 text-xs font-bold">
                  <span className="text-muted">{t("mushaf.compStart")}</span>
                  <span className="font-black text-ink">
                    {formatDateTime(session.sessionStartTime, locale)}
                  </span>
                </div>
                {session.sessionEndTime && (
                  <div className="flex items-center justify-between gap-3 text-xs font-bold">
                    <span className="text-muted">{t("mushaf.compTime")}</span>
                    <span className="font-black text-ink">
                      {formatDateTime(session.sessionEndTime, locale)}
                    </span>
                  </div>
                )}
                {durationMs > 0 && (
                  <div className="flex items-center justify-between gap-3 text-xs font-bold">
                    <span className="text-muted">{t("mushaf.compDuration")}</span>
                    <span className="font-black text-ink">
                      {t("mushaf.duration", {
                        h: String(Math.floor(durationMs / 3600000)),
                        m: String(Math.max(1, Math.round((durationMs % 3600000) / 60000))),
                      })}
                    </span>
                  </div>
                )}
              </div>

              {!customRange && (
                <p className="mt-4 rounded-xl bg-success-soft px-3 py-2.5 text-xs font-bold text-success">
                  {t("mushaf.tomorrow", {
                    from: String(data.tomorrowStart),
                    to: String(data.tomorrowEnd),
                    n: String(data.tomorrowPages),
                  })}
                </p>
              )}

              <button
                type="button"
                onClick={onBack}
                className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gold text-sm font-black text-primary-deep shadow-[0_16px_40px_-16px_rgba(177,138,62,0.7)] transition active:scale-[0.98]"
              >
                {t("mushaf.finishWard")}
              </button>
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onGoReflection}
                  className="flex h-11 items-center justify-center gap-1.5 rounded-2xl bg-primary text-[11px] font-black text-white transition active:scale-[0.98]"
                >
                  <Sparkles size={14} />
                  {t("mushaf.compReflect")}
                </button>
                <button
                  type="button"
                  onClick={onReview}
                  className="flex h-11 items-center justify-center gap-1.5 rounded-2xl bg-surface-2 text-[11px] font-black text-ink ring-1 ring-line transition active:scale-[0.98]"
                >
                  <BookOpen size={14} />
                  {t("mushaf.compReview")}
                </button>
              </div>
              <button
                type="button"
                onClick={readAgain}
                className="mt-2.5 h-11 w-full rounded-2xl bg-surface text-sm font-black text-muted ring-1 ring-line transition active:scale-[0.98]"
              >
                {t("mushaf.readAgain")}
              </button>
            </div>
          </div>
        )}
      </main>

      {/* ── READER FOOTER (overlay) ──────────────────────────────────────
          Also an overlay: the page keeps the full height and the tools fade
          over it, so hiding them never reflows the mushaf and the last lines
          of a page are never squeezed or moved. */}
      {!celebration && (
        <footer
          ref={footerRef}
          aria-hidden={!chrome}
          inert={!chrome}
          className={`mushaf-bar mushaf-bar-bottom mushaf-bar-overlay absolute inset-x-0 bottom-0 z-30 transition-[opacity,transform] duration-200 ease-out ${
            chrome
              ? "pointer-events-auto translate-y-0 opacity-100"
              : "pointer-events-none translate-y-3 opacity-0"
          }`}
          style={{ paddingBottom: "max(0.15rem, var(--mushaf-safe-bottom))" }}
        >
          {/* Every transport/guide row is gone: recitation, page turning and
              guided walking all live in the floating circular tools menu. The
              footer keeps only the progress line, so the page regains the full
              band those rows used to occupy. */}

          {/* PROGRESS + WARD RANGE — the reading progress of the current
              mode, and the way into the ward sheet that explains it. */}
          <div className="flex items-center gap-2.5 px-4 pt-1 pb-1.5">
            {/* The page number lives in the header, so the footer no longer
                repeats it. The bar alone shows progress, and tapping it opens
                the ward sheet the old text button opened. */}
            <button
              type="button"
              onClick={() => setWardOpen(true)}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(donePct)}
              aria-label={
                isQuranMode
                  ? t("mushaf.quranMode")
                  : t("mushaf.wardCount", {
                      done: String(wardReached),
                      total: String(rangeTotal),
                    })
              }
              className="mushaf-bar-track relative h-[3px] min-w-0 flex-1 overflow-hidden rounded-full"
            >
              <span
                className="mushaf-bar-fill absolute inset-y-0 start-0 rounded-full transition-[width] duration-500 ease-out"
                style={{ width: `${donePct}%` }}
              />
            </button>
            {/* The percentage lives in the corner ring; repeating it here
                was a second copy of the same number in the same band. */}

          </div>

          {/* DONE LINE — only the completed state keeps a calm confirmation
              line here; it never becomes a second row of actions. */}
          {isDone && (
            <div
              className="flex items-center justify-center gap-1.5 pb-0.5 pt-1.5 text-[11px] font-black"
              style={{ color: "var(--mgold-strong)" }}
            >
              <BookOpen size={13} />
              {t("mushaf.doneToday")}
            </div>
          )}

          {/* CONTROL DOCK — the shallow circular row that closes the screen,
              the way a modern Quran app does: page back, recitation, text
              size, tools panel, page forward. Icons only, one gold action.
              Every action here is a shortcut to a control the tools panel
              also owns, so the dock adds reach without inventing a second
              navigation surface or losing anything when it fades away. */}
          <div className="mushaf-dock flex items-stretch gap-1.5 px-4 pb-1.5">
            <DockButton
              icon={<Check size={15} strokeWidth={2.6} />}
              label={t("mushaf.finishPage")}
              short={t("mushaf.finishShort")}
              grow
              finish
              disabled={page === null || (isQuranMode ? !canNext : isDone)}
              onClick={finishPage}
            />
            {/* Previous + next share one pill: the dock keeps four controls,
                and both directions stay one tap away. */}
            <div
              className="flex flex-1 items-stretch overflow-hidden rounded-[9px]"
              style={{
                border: "1px solid color-mix(in oklab, var(--mgold) 34%, transparent)",
                background: "color-mix(in oklab, var(--mpaper-top) 88%, white)",
                boxShadow: "0 6px 14px -12px color-mix(in oklab, var(--mink) 50%, transparent)",
              }}
            >
              <button
                type="button"
                onClick={goPrevP}
                disabled={!canPrev}
                aria-label={t("mushaf.prevShort")}
                className="flex flex-1 items-center justify-center transition active:scale-95 disabled:opacity-35"
                style={{ color: "var(--mink)" }}
              >
                <ChevronLeft size={16} className="rtl:-scale-x-100" />
              </button>
              <span
                aria-hidden
                className="w-px self-stretch"
                style={{ background: "color-mix(in oklab, var(--mgold) 30%, transparent)" }}
              />
              <button
                type="button"
                onClick={goNextP}
                disabled={!canNext}
                aria-label={t("mushaf.nextShort")}
                className="flex flex-1 items-center justify-center transition active:scale-95 disabled:opacity-35"
                style={{ color: "var(--mink)" }}
              >
                <ChevronRight size={16} className="rtl:-scale-x-100" />
              </button>
            </div>
            <DockButton
              icon={toolsOpen ? <X size={16} /> : <SlidersHorizontal size={16} />}
              label={t("mushaf.tools")}
              short={t("mushaf.tools")}
              active={toolsOpen}
              expanded={toolsOpen}
              toolsTrigger
              onClick={() => {
                if (toolsOpen) closeTools();
                else {
                  setToolsOpen(true);
                  pokeChrome();
                }
              }}
            />
            <DockButton
              icon={audio.player.isPlaying ? <Pause size={15} /> : <PlayOrb size={24} />}
              short={audio.player.isPlaying ? t("mushaf.listenStopShort") : t("mushaf.listenShort")}
              label={t(audio.player.isPlaying ? "mushaf.listenPause" : "mushaf.playPage")}
              active={audio.player.isPlaying}
              disabled={page === null}
              primary
              onClick={() => {
                if (audio.currentTrack) {
                  if (audio.player.isPlaying) audio.actions.pause();
                  else audio.actions.play();
                } else {
                  void handleListen();
                }
              }}
            />
          </div>
        </footer>
      )}

      {videoSheetOpen && pageSurahVideo && (
        <SurahVideoSheet video={pageSurahVideo} onClose={() => setVideoSheetOpen(false)} />
      )}

      {/* PAGE INFO SHEET */}
      {infoOpen && page !== null && info && (
        <div
          ref={infoSheetRef}
          role="dialog"
          aria-modal="true"
          aria-label={t("mushaf.pageInfoA11y")}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
          onClick={() => setInfoOpen(false)}
        >
          <div
            className="animate-sheet-up w-full max-w-3xl rounded-t-3xl border-t border-line/70 bg-surface px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-5"
            onClick={(e) => e.stopPropagation()}
            dir={locale === "ar" ? "rtl" : "ltr"}
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gold-soft text-gold-strong">
                  <BookOpen size={18} />
                </div>
                <div>
                  <p className="text-base font-black">{t("mushaf.surah", { name: info.surah })}</p>
                  <p className="mt-0.5 text-xs font-bold text-muted">
                    {t("mushaf.pageAyahs", {
                      from: String(info.ayahFrom),
                      to: String(info.ayahTo),
                    })}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInfoOpen(false)}
                aria-label={t("ui.close")}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface text-muted ring-1 ring-line transition active:scale-95"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-2xl bg-surface-soft px-4 py-3">
              <p className="text-xs font-black text-ink">
                {t("mushaf.pageNumber", { page: String(info.page) })}
              </p>
              <p className="text-xs font-black text-gold-strong">
                {t("mushaf.posLine", {
                  j: String(info.juz),
                  h: String(info.hizb),
                  q: String(info.quarter),
                })}
              </p>
            </div>

            {isQuranMode ? (
              <div className="mt-3 rounded-2xl bg-surface-soft p-3.5">
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-xs font-bold text-muted">{t("mushaf.quranProgress")}</p>
                  <p className="text-xs font-black text-gold-strong">
                    {t("mushaf.quranProgressOf", {
                      done: String(quranProgress),
                      total: String(rangeTotal),
                    })}
                  </p>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-line/50">
                  <div
                    className="progress-animated-bar h-full rounded-full"
                    style={{
                      width: `${quranPct}%`,
                      background: `linear-gradient(90deg, ${GOLD}, #d9b96f)`,
                    }}
                  />
                </div>
              </div>
            ) : (
              <div className="mt-3 rounded-2xl bg-surface-soft p-3.5">
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-xs font-bold text-muted">{t("mushaf.wardProgress")}</p>
                  <p className="text-xs font-black text-gold-strong">
                    {t("mushaf.ofPages", {
                      done: String(wardReached),
                      total: String(rangeTotal),
                    })}
                  </p>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-line/50">
                  <div
                    className="progress-animated-bar h-full rounded-full"
                    style={{
                      width: `${donePct}%`,
                      background: `linear-gradient(90deg, ${GOLD}, #d9b96f)`,
                    }}
                  />
                </div>
              </div>
            )}

            <div className={`mt-3 grid gap-2.5 ${isQuranMode ? "grid-cols-1" : "grid-cols-2"}`}>
              <div className="rounded-2xl bg-surface-soft p-3 text-center">
                <p className="text-xs font-bold text-muted">{t("mushaf.sessionTime")}</p>
                <p className="mt-1 text-[12px] font-black text-ink">{elapsedLabel}</p>
              </div>
              {!isQuranMode && (
                <div className="rounded-2xl bg-surface-soft p-3 text-center">
                  <p className="text-xs font-bold text-muted">{t("mushaf.streakLabel")}</p>
                  <p className="mt-1 text-[12px] font-black text-gold-strong">
                    {t("mushaf.streakDays", { n: String(data.streak) })}
                  </p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={saveBookmark}
              className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-surface text-xs font-black text-gold-strong ring-1 ring-gold/40 transition active:scale-[0.98]"
            >
              <Bookmark size={14} strokeWidth={2.6} />
              {t("mushaf.bookmark")}
            </button>
          </div>
        </div>
      )}

      {/* WARD INFO SHEET / QURAN MODE INFO SHEET */}
      {wardOpen && wardStartInfo && (
        <div
          ref={wardSheetRef}
          role="dialog"
          aria-modal="true"
          aria-label={t("mushaf.wardA11y")}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
          onClick={() => setWardOpen(false)}
        >
          <div
            className="animate-sheet-up w-full max-w-3xl rounded-t-3xl border-t border-line/70 bg-surface px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-5"
            onClick={(e) => e.stopPropagation()}
            dir={locale === "ar" ? "rtl" : "ltr"}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-black">
                  {isQuranMode ? t("mushaf.fullMushaf") : t("mushaf.wardInfo")}
                </p>
                <p className="mt-0.5 text-xs font-bold text-muted">
                  {t("mushaf.surah", { name: wardStartInfo.surah })}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWardOpen(false)}
                aria-label={t("ui.close")}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface text-muted ring-1 ring-line transition active:scale-95"
              >
                <X size={16} />
              </button>
            </div>

            {isQuranMode ? (
              <div className="mt-4 flex items-center justify-center gap-2 rounded-2xl bg-surface-2 px-4 py-3 text-sm font-black text-ink">
                {t("mushaf.quranProgressOf", {
                  done: String(quranProgress),
                  total: String(rangeTotal),
                })}
              </div>
            ) : (
              <div className="mt-4 flex items-center justify-center gap-2 rounded-2xl bg-gold-soft px-4 py-3 text-sm font-black text-gold-strong">
                {t("mushaf.wardOf", {
                  from: String(range.start),
                  to: String(range.end),
                })}
              </div>
            )}

            {isQuranMode ? (
              <>
            <div className="mt-3 grid grid-cols-3 gap-2.5">
              <div className="rounded-2xl bg-surface-soft p-3 text-center">
                <p className="text-xs font-bold text-muted">
                  {isQuranMode ? t("mushaf.quranProgress") : t("mushaf.wardProgress")}
                </p>
                <p className="mt-1 text-[12px] font-black text-ink">
                  {isQuranMode
                    ? `${String(quranProgress)} / ${String(rangeTotal)}`
                    : `${String(wardReached)} / ${String(rangeTotal)}`}
                </p>
              </div>
              <div className="rounded-2xl bg-surface-soft p-3 text-center">
                <p className="text-xs font-bold text-muted">
                  {isQuranMode ? t("mushaf.remainingPages") : t("mushaf.remainingPages")}
                </p>
                <p className="mt-1 text-[12px] font-black text-ink">
                  {String(isQuranMode ? Math.max(0, rangeTotal - quranProgress) : remainingPages)}
                </p>
              </div>
              <div className="rounded-2xl bg-surface-soft p-3 text-center">
                <p className="text-xs font-bold text-muted">
                  {page !== null && page < range.end
                    ? t("mushaf.nextPageShort")
                    : t("mushaf.currentPageShort")}
                </p>
                <p className="mt-1 text-[12px] font-black text-ink">
                  {String(
                    page !== null && page < range.end ? page + 1 : page ?? range.start,
                  )}
                </p>
              </div>
            </div>

            {isQuranMode ? null : session.projectName || session.wirdId ? (
              <div className="mt-3 rounded-2xl bg-surface-soft p-3.5">
                {session.projectName && (
                  <div className="flex items-center justify-between gap-3 text-xs font-bold">
                    <span className="text-muted">{t("mushaf.compProject")}</span>
                    <span className="font-black text-ink">{session.projectName}</span>
                  </div>
                )}
                {session.wirdId && (
                  <div className="mt-1.5 flex items-center justify-between gap-3 text-xs font-bold">
                    <span className="text-muted">Wird</span>
                    <span className="font-black text-ink">{session.wirdId}</span>
                  </div>
                )}
              </div>
            ) : null}

            <button
              type="button"
              onClick={() => {
                setWardOpen(false);
                goTo(lastPageTarget());
              }}
              className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gold text-sm font-black text-primary-deep shadow-[0_16px_40px_-16px_rgba(177,138,62,0.7)] transition active:scale-[0.98]"
            >
              <ArrowLeft size={16} className="rotate-180 rtl:rotate-0" />
              {t(isQuranMode ? "mushaf.continueReading" : "mushaf.continueReading")}
            </button>

              </>
            ) : (
              /* One question, in the reader where the page is: start today's
                 ward from here. Everything else about the plan lives in the
                 Progress tab, so this sheet does not repeat it. */
              <>
                <p className="mt-4 text-center text-sm font-black text-ink">
                  {t("mushaf.startWardHere", { page: String(page ?? range.start) })}
                </p>
                <div className="mt-3 flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      data.updateSetting("currentPage", page ?? range.start);
                      setWardOpen(false);
                    }}
                    className="flex h-12 flex-1 items-center justify-center rounded-2xl bg-gold text-sm font-black text-primary-deep shadow-[0_16px_40px_-16px_rgba(177,138,62,0.7)] transition active:scale-[0.98]"
                  >
                    {t("mushaf.startWardConfirm")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setWardOpen(false)}
                    className="flex h-12 flex-1 items-center justify-center rounded-2xl border border-line bg-surface-2 text-sm font-bold text-muted transition active:scale-[0.98]"
                  >
                    {t("ui.cancel")}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── TOOLS PANEL ─────────────────────────────────────────────────
          The dock's last control opens this floating panel of circular tools;
          everything it contains used to live in a row or in the buried "more"
          sheet, so no function was lost. The panel is an overlay above the page
          and closes with the rest of the chrome. */}
      {!celebration && (
        <>
          {toolsOpen && (
            <>
              <div
                data-tools-overlay
                aria-hidden
                className="absolute inset-0 z-40"
                onClick={closeTools}
              />
              <div
                ref={toolsPanelRef}
                data-tools-panel
                role="dialog"
                aria-modal="true"
                aria-label={t("mushaf.tools")}
                dir={locale === "ar" ? "rtl" : "ltr"}
                className="mushaf-tools-panel animate-scale-in-soft absolute end-3 z-50 w-[min(20.5rem,calc(100vw-1.5rem))] overflow-y-auto rounded-[26px] p-3"
                style={{
                  bottom: "calc(var(--mushaf-bar-bot-h, 0px) + 0.6rem)",
                  maxHeight:
                    "calc(var(--mushaf-h) - var(--mushaf-bar-top-h, 0px) - var(--mushaf-bar-bot-h, 0px) - 1.6rem)",
                }}
              >
                <div className="mb-2 flex items-start justify-between gap-2 px-1">
                  <div className="min-w-0">
                    <p className="text-sm font-black" style={{ color: "var(--mink)" }}>
                      {t("mushaf.tools")}
                    </p>
                    <p
                      className="mt-0.5 truncate text-[10px] font-bold"
                      style={{ color: "var(--mmuted)" }}
                    >
                      {t("mushaf.toolsHint")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={closeTools}
                    aria-label={t("ui.close")}
                    className="mushaf-bar-btn flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                  >
                    <X size={15} />
                  </button>
                </div>

                <div className="flex flex-col gap-1">
                  <ToolRow
                    icon={<BookMarked size={18} />}
                    label={t("mushaf.bookmarksShort")}
                    onClick={() => {
                      closeTools();
                      setBookmarksOpen(true);
                    }}
                  />
                  <ToolRow
                    icon={<LocateFixed size={18} />}
                    label={t("mushaf.jumpBtn")}
                    onClick={() => {
                      setJumpValue(String(page ?? range.start));
                      closeTools();
                      setJumpOpen(true);
                    }}
                  />
                  {/* One control for the continuous scroll: it opens the
                      stacked pages (hands-free at the saved speed) and closes
                      them again. The separate auto-scroll, speed and
                      up/down rows are gone — they were the same action. */}
                  <ToolRow
                    icon={scrollMode ? <Pause size={18} /> : <ChevronDown size={18} />}
                    label={t("mushaf.descendShort")}
                    active={scrollMode}
                    disabled={page === null}
                    onClick={() => {
                      if (scrollMode) endWalk();
                      else startWalk(1);
                      closeTools();
                    }}
                  />
                  <ToolRow
                    icon={<Type size={18} />}
                    label={t("mushaf.textSize")}
                    onClick={() => {
                      closeTools();
                      setTextSizeOpen(true);
                    }}
                  />
                  <ToolRow
                    icon={<List size={18} />}
                    label={t("mushaf.toolIndex")}
                    onClick={() => {
                      setIndexQuery("");
                      closeTools();
                      setIndexOpen(true);
                    }}
                  />
                  <ToolRow
                    icon={<Library size={18} />}
                    label={t("mushaf.modeShort")}
                    onClick={() => {
                      handleModeSwitch(isQuranMode ? "ward" : "quran");
                      closeTools();
                    }}
                  />
                </div>
              </div>
            </>
          )}
        </>
      )}

      {/* TEXT SIZE SHEET — A-/A/A+ with a live paper preview and the persisted
          fit chips. This is the only place that changes page scale, so text
          size and page fit can never disagree. */}
      {textSizeOpen && (
        <div
          ref={textSheetRef}
          role="dialog"
          aria-modal="true"
          aria-label={t("mushaf.textSize")}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
          onClick={() => setTextSizeOpen(false)}
        >
          <div
            className="animate-sheet-up max-h-[88dvh] w-full max-w-3xl overflow-y-auto overscroll-contain rounded-t-3xl border-t border-line/70 bg-surface px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5"
            onClick={(e) => e.stopPropagation()}
            dir={locale === "ar" ? "rtl" : "ltr"}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-black">{t("mushaf.textSize")}</p>
                <p className="mt-0.5 text-xs font-bold text-muted">
                  {t("mushaf.textSizeHint")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTextSizeOpen(false)}
                aria-label={t("ui.close")}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface text-muted ring-1 ring-line transition active:scale-95"
              >
                <X size={16} />
              </button>
            </div>

            <div className="mt-4 flex items-center gap-4 rounded-2xl bg-surface-soft p-3.5">
              <div
                className="relative mx-auto h-24 w-16 shrink-0 overflow-hidden rounded-md border border-gold/35"
                style={{
                  background: "linear-gradient(180deg, #f3e3b3, #ead7a4)",
                  boxShadow: "0 10px 22px -14px rgba(0,0,0,0.7)",
                }}
                aria-hidden
              >
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <span
                    key={i}
                    className="absolute start-1.5 block h-[3px] rounded-full bg-[#6b572f]/45"
                    style={{ top: 10 + i * 13, width: i % 2 === 0 ? "72%" : "58%" }}
                  />
                ))}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-black">{t("mushaf.textPreview")}</p>
                <p className="mt-1 truncate text-[11px] font-bold text-gold-strong">
                  {t(`mushaf.fit_${fitMode}`)}
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => stepTextSize(-1)}
                aria-label={t("mushaf.textSmaller")}
                className="flex h-14 flex-col items-center justify-center rounded-2xl bg-surface text-ink ring-1 ring-line transition active:scale-[0.98]"
              >
                <span className="text-lg font-black leading-none">A−</span>
                <span className="mt-1 text-[10px] font-bold text-muted">
                  {t("mushaf.textSmaller")}
                </span>
              </button>
              <button
                type="button"
                onClick={resetTextSize}
                aria-label={t("mushaf.textReset")}
                className="flex h-14 flex-col items-center justify-center rounded-2xl bg-gold text-primary-deep transition active:scale-[0.98]"
              >
                <span className="text-lg font-black leading-none">A</span>
                <span className="mt-1 text-[10px] font-bold">{t("mushaf.textReset")}</span>
              </button>
              <button
                type="button"
                onClick={() => stepTextSize(1)}
                aria-label={t("mushaf.textLarger")}
                className="flex h-14 flex-col items-center justify-center rounded-2xl bg-surface text-ink ring-1 ring-line transition active:scale-[0.98]"
              >
                <span className="text-lg font-black leading-none">A+</span>
                <span className="mt-1 text-[10px] font-bold text-muted">
                  {t("mushaf.textLarger")}
                </span>
              </button>
            </div>

            <div className="mt-5">
              <p className="text-sm font-black">{t("mushaf.fitMode")}</p>
              <p className="mb-2.5 mt-0.5 text-[11px] font-bold text-muted">
                {t("mushaf.fitModeHint")}
              </p>
              <div className="grid grid-cols-5 gap-1.5">
                {MUSHAF_FITS.map((id) => {
                  const activeFit = fitMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => switchFit(id)}
                      aria-pressed={activeFit}
                      className={`flex items-center justify-center rounded-2xl border px-0.5 py-2.5 text-[11px] font-black leading-tight transition active:scale-[0.97] ${
                        activeFit
                          ? "border-gold bg-gold text-primary-deep shadow-sm"
                          : "border-line bg-surface text-muted"
                      }`}
                    >
                      {t(`mushaf.fit_${id}`)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* APPEARANCE / THEME SHEET */}
      {themeOpen && (
        <div
          ref={themeSheetRef}
          role="dialog"
          aria-modal="true"
          aria-label={t("mushaf.appearance")}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
          onClick={() => setThemeOpen(false)}
        >
          <div
            className="animate-sheet-up w-full max-w-3xl rounded-t-3xl border-t border-line/70 bg-surface px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5"
            onClick={(e) => e.stopPropagation()}
            dir={locale === "ar" ? "rtl" : "ltr"}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-black">{t("mushaf.appearance")}</p>
                <p className="mt-0.5 text-xs font-bold text-muted">{t("mushaf.appearanceHint")}</p>
              </div>
              <button
                type="button"
                onClick={() => setThemeOpen(false)}
                aria-label={t("ui.close")}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface text-muted ring-1 ring-line transition active:scale-95"
              >
                <X size={16} />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {MUSHAF_THEMES.map((th) => {
                const active = mushafTheme === th.id;
                return (
                  <button
                    key={th.id}
                    type="button"
                    onClick={() => switchTheme(th.id)}
                    aria-pressed={active}
                    className={`relative flex flex-col items-stretch overflow-hidden rounded-2xl border text-right transition active:scale-[0.98] ${
                      active ? "border-gold ring-2 ring-gold/50" : "border-line"
                    }`}
                  >
                    {/* The swatch is the theme's own paper and ink, so two
                        warm themes never look like the same card. */}
                    <div className="flex h-16 items-center justify-center" style={{ background: th.page }}>
                      <div
                        className="h-10 w-7 rounded-sm ring-1"
                        style={{ background: th.page, boxShadow: "0 6px 14px -6px rgba(0,0,0,0.45)", borderColor: `${th.ink}33` }}
                      >
                        <div className="mx-1.5 mt-2.5 h-0.5 w-1/2 rounded-full" style={{ background: th.ink, opacity: 0.65 }} />
                        <div className="mx-1.5 mt-1.5 h-0.5 w-2/3 rounded-full" style={{ background: th.ink, opacity: 0.4 }} />
                      </div>
                    </div>
                    <div className="flex items-center gap-2 px-3 py-2.5">
                      <span className="min-w-0 flex-1 truncate text-sm font-black">
                        {t(`mushaf.theme_${th.id}`)}
                      </span>
                      {active && (
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gold text-[10px] font-black text-primary-deep">
                          <Check size={11} strokeWidth={3.5} />
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Page fit moved to the text-size sheet. It is the same setting,
                so keeping one owner prevents the two controls disagreeing. */}
          </div>
        </div>
      )}

      {/* SEARCH SHEET */}
      {searchOpen && (
        <div
          ref={searchSheetRef}
          role="dialog"
          aria-modal="true"
          aria-label={t("mushaf.searchTitle")}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="animate-sheet-up relative flex max-h-[82dvh] w-full max-w-3xl flex-col rounded-t-3xl border-t border-line/70 bg-surface px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5"
            onClick={(e) => e.stopPropagation()}
            dir={locale === "ar" ? "rtl" : "ltr"}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-black">{t("mushaf.searchTitle")}</p>
                <p className="mt-0.5 text-xs font-bold text-muted">{t("mushaf.searchHint")}</p>
              </div>
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label={t("ui.close")}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface text-muted ring-1 ring-line transition active:scale-95"
              >
                <X size={16} />
              </button>
            </div>

            <input
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("mushaf.searchHint")}
              className="mt-4 h-12 w-full rounded-2xl border border-line bg-surface-soft px-4 text-sm font-bold text-ink outline-none transition placeholder:text-muted/70 focus:ring-2 focus:ring-gold/60"
            />

            <div className="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain pb-1">
              {searchQuery.trim().length === 0 && recentSearches.length > 0 && (
                <div className="mb-2">
                  <div className="flex items-center justify-between px-1 pb-1.5">
                    <p className="text-[11px] font-black text-muted">{t("mushaf.recentSearches")}</p>
                    <button
                      type="button"
                      onClick={clearRecentSearches}
                      className="text-[11px] font-bold text-danger/80 transition hover:text-danger"
                    >
                      {t("mushaf.clearRecentSearches")}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {recentSearches.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => setSearchQuery(q)}
                        className="rounded-full border border-line bg-surface-soft px-3 py-1.5 text-[12px] font-bold text-ink transition active:scale-95"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {searchQuery.trim().length >= 2 && searchResults.length === 0 && surahSearchResults.length === 0 ? (
                <p className="py-10 text-center text-sm font-bold text-muted">
                  {t("mushaf.searchEmpty")}
                </p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {surahSearchResults.length > 0 && (
                    <>
                      <p className="px-1 pt-1 text-[11px] font-black text-muted">
                        {t("mushaf.searchSurahs")}
                      </p>
                      {surahSearchResults.map((s) => (
                        <button
                          key={`surah-${s.id}`}
                          type="button"
                          onClick={() => {
                            rememberSearch(searchQuery);
                            setSearchOpen(false);
                            if (s.page !== null) goTo(s.page);
                          }}
                          className="flex items-center justify-between gap-2 rounded-2xl border border-gold/25 bg-gold-soft/40 px-3 py-2.5 text-right transition active:scale-[0.99]"
                        >
                          <span className="truncate text-sm font-black text-ink">
                            {t("mushaf.surah", { name: s.name })}
                          </span>
                          {s.page !== null && (
                            <span className="shrink-0 rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-black text-gold-strong">
                              {t("mushaf.indexPage", { p: String(s.page) })}
                            </span>
                          )}
                        </button>
                      ))}
                      {searchResults.length > 0 && (
                        <p className="px-1 pt-1 text-[11px] font-black text-muted">
                          {t("mushaf.searchVerses")}
                        </p>
                      )}
                    </>
                  )}
                  {searchResults.map((r) => (
                    <button
                      key={r.ref}
                      type="button"
                      onClick={() => {
                        rememberSearch(searchQuery);
                        setSearchOpen(false);
                        if (r.page !== null) goTo(r.page);
                      }}
                      className="rounded-2xl px-3 py-2.5 text-right transition hover:bg-surface-soft active:scale-[0.99]"
                    >
                      <span className="block truncate font-quran text-base leading-snug">
                        {highlightSegments(r.text, searchQuery).map((seg, i) =>
                          seg.hit ? (
                            <mark key={i} className="rounded bg-gold/40 text-inherit">
                              {seg.t}
                            </mark>
                          ) : (
                            <span key={i}>{seg.t}</span>
                          )
                        )}
                      </span>
                      <span className="mt-1 flex items-center justify-between gap-2">
                        <span className="truncate text-[11px] font-bold text-muted">
                          {t("mushaf.surah", { name: r.surah })} •{" "}
                          {t("mushaf.searchAyah", { n: String(r.ayah) })}
                        </span>
                        {r.page !== null && (
                          <span className="shrink-0 rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-black text-gold-strong">
                            {t("mushaf.indexPage", { p: String(r.page) })}
                          </span>
                        )}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* JUMP TO PAGE SHEET */}
      {jumpOpen && (
        <div
          ref={jumpSheetRef}
          role="dialog"
          aria-modal="true"
          aria-label={t("mushaf.jumpA11y")}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
          onClick={() => setJumpOpen(false)}
        >
          <div
            className="animate-sheet-up w-full max-w-3xl rounded-t-3xl border-t border-line/70 bg-surface px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6"
            onClick={(e) => e.stopPropagation()}
            dir={locale === "ar" ? "rtl" : "ltr"}
          >
            <p className="text-center text-base font-black">
              {t(isQuranMode ? "mushaf.quranJumpTitle" : "mushaf.jumpTitle")}
            </p>
            <p className="mt-1 text-center text-xs font-bold text-muted">
              {t(isQuranMode ? "mushaf.quranJumpHint" : "mushaf.jumpHint", {
                from: String(range.start),
                to: String(range.end),
              })}
            </p>

            <input
              autoFocus
              type="number"
              inputMode="numeric"
              dir="ltr"
              value={jumpValue}
              onChange={(e) => setJumpValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") jumpTo(jumpValue);
              }}
              placeholder={String(page ?? range.start)}
              className="mt-5 h-16 w-full rounded-2xl border border-gold/50 bg-surface-soft text-center text-2xl font-black text-ink outline-none transition focus:ring-2 focus:ring-gold/60"
            />

            <button
              type="button"
              onClick={() => jumpTo(jumpValue)}
              className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gold text-sm font-black text-primary-deep shadow-[0_16px_40px_-16px_rgba(177,138,62,0.7)] transition active:scale-[0.97]"
            >
              {t(isQuranMode ? "mushaf.quranJumpBtn" : "mushaf.jumpBtn")}
            </button>
          </div>
        </div>
      )}

      {/* MUSHAF INDEX SHEET (surahs + juz) */}
      {indexOpen && quran.dataset && quran.meta && (
        <div
          ref={indexSheetRef}
          role="dialog"
          aria-modal="true"
          aria-label={t("mushaf.indexTitle")}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
          onClick={() => setIndexOpen(false)}
        >
          <div
            className="animate-sheet-up flex max-h-[82dvh] w-full max-w-3xl flex-col rounded-t-3xl border-t border-line/70 bg-surface px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5"
            onClick={(e) => e.stopPropagation()}
            dir={locale === "ar" ? "rtl" : "ltr"}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-black">{t("mushaf.indexTitle")}</p>
                {!isQuranMode && (
                  <p className="mt-0.5 text-xs font-bold text-muted">
                    {t("mushaf.indexWardHint")}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setIndexOpen(false)}
                aria-label={t("ui.close")}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface text-muted ring-1 ring-line transition active:scale-95"
              >
                <X size={16} />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 rounded-2xl bg-surface-soft p-1.5">
              {(["surahs", "juz"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setIndexTab(tab)}
                  className={`h-10 rounded-xl text-xs font-black transition active:scale-[0.98] ${
                    indexTab === tab
                      ? "bg-gold text-primary-deep shadow-[0_10px_28px_-14px_rgba(177,138,62,0.8)]"
                      : "text-muted"
                  }`}
                >
                  {t(tab === "surahs" ? "mushaf.indexSurahs" : "mushaf.indexJuz")}
                </button>
              ))}
            </div>

            {indexTab === "surahs" && (
              <input
                value={indexQuery}
                onChange={(e) => setIndexQuery(e.target.value)}
                placeholder={t("mushaf.indexSearch")}
                className="mt-3 h-12 w-full rounded-2xl border border-line bg-surface-soft px-4 text-sm font-bold text-ink outline-none transition placeholder:text-muted/70 focus:ring-2 focus:ring-gold/60"
              />
            )}

            {surahFan && (
              <SurahActionFan
                name={surahFan.name}
                actions={[
                  {
                    key: "open",
                    label: t("mushaf.fanOpen"),
                    icon: <BookOpen size={18} />,
                    dx: -76,
                    dy: -18,
                    onPick: () => {
                      setSurahFan(null);
                      setIndexOpen(false);
                      goTo(surahFan.start);
                    },
                  },
                  {
                    key: "listen",
                    label: t("mushaf.fanListen"),
                    icon: <Headphones size={18} />,
                    dx: 0,
                    dy: -44,
                    onPick: () => {
                      setSurahFan(null);
                      setIndexOpen(false);
                      goTo(surahFan.start);
                      void audio.actions.loadSurah(surahFan.id, 1);
                    },
                  },
                  ...(videoForSurah(surahFan.id)
                    ? [
                        {
                          key: "video",
                          label: t("mushaf.fanVideo"),
                          icon: <PlayCircle size={18} />,
                          dx: 76,
                          dy: -18,
                          onPick: () => {
                            setSurahFan(null);
                            setIndexOpen(false);
                            goTo(surahFan.start);
                            setVideoSheetOpen(true);
                          },
                        },
                      ]
                    : []),
                ]}
                onClose={() => setSurahFan(null)}
              />
            )}

            <div className="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain pb-1">
              {indexTab === "surahs" ? (
                filteredSurahs.length === 0 ? (
                  <p className="py-10 text-center text-sm font-bold text-muted">
                    {t("mushaf.indexEmpty")}
                  </p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {filteredSurahs.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onPointerDown={() => {
                          surahPressFired.current = false;
                          surahPressTimer.current = window.setTimeout(() => {
                            surahPressFired.current = true;
                            setSurahFan({ id: r.id, name: r.name, start: r.start, count: r.count });
                          }, 420);
                        }}
                        onPointerUp={() => {
                          if (surahPressTimer.current) window.clearTimeout(surahPressTimer.current);
                          surahPressTimer.current = null;
                        }}
                        onPointerLeave={() => {
                          if (surahPressTimer.current) window.clearTimeout(surahPressTimer.current);
                          surahPressTimer.current = null;
                        }}
                        onClick={() => {
                          if (surahPressFired.current) {
                            surahPressFired.current = false;
                            return;
                          }
                          setIndexOpen(false);
                          goTo(r.start);
                        }}
                        className="flex items-center gap-3 rounded-2xl px-3 py-2.5 text-right transition hover:bg-surface-soft active:scale-[0.99]"
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gold-soft text-xs font-black text-gold-strong">
                          {String(r.id)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-quran text-base leading-snug">
                            {r.name}
                          </span>
                          <span className="block truncate text-[11px] font-bold text-muted">
                            {r.transliteration} ÷ {String(r.count)}{" "}
                            {t("quran.ayahMany")}
                          </span>
                        </span>
                        <span className="shrink-0 rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-black text-gold-strong">
                          {t("mushaf.indexPage", { p: String(r.start) })}
                        </span>
                      </button>
                    ))}
                  </div>
                )
              ) : (
                <div className="flex flex-col gap-1.5">
                  {juzIndex.map((r) => (
                    <button
                      key={r.juz}
                      type="button"
                      onClick={() => {
                        setIndexOpen(false);
                        goTo(r.start);
                      }}
                      className="flex items-center gap-3 rounded-2xl px-3 py-2.5 text-right transition hover:bg-surface-soft active:scale-[0.99]"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gold-soft text-xs font-black text-gold-strong">
                        {String(r.juz)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-black">
                          {t("mushaf.indexJuzOf", { n: String(r.juz) })}
                        </span>
                        {r.surah && (
                          <span className="block truncate text-[11px] font-bold text-muted">
                            {t("mushaf.indexStartsWith", { name: r.surah })}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-black text-gold-strong">
                        {t("mushaf.indexPage", { p: String(r.start) })}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* BOOKMARKS SHEET */}
      {bookmarksOpen && (
        <div
          ref={marksSheetRef}
          role="dialog"
          aria-modal="true"
          aria-label={t("mushaf.bookmarksTitle")}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
          onClick={() => setBookmarksOpen(false)}
        >
          <div
            className="animate-sheet-up flex max-h-[70dvh] w-full max-w-3xl flex-col rounded-t-3xl border-t border-line/70 bg-surface px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5"
            onClick={(e) => e.stopPropagation()}
            dir={locale === "ar" ? "rtl" : "ltr"}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-black">{t("mushaf.bookmarksTitle")}</p>
                <p className="mt-0.5 text-xs font-bold text-muted">
                  {t("mushaf.bookmarksCount", { n: String(bookmarkRows.length) })}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBookmarksOpen(false)}
                aria-label={t("ui.close")}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface text-muted ring-1 ring-line transition active:scale-95"
              >
                <X size={16} />
              </button>
            </div>

            <div className="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain pb-1">
              {bookmarkRows.length === 0 ? (
                <p className="py-10 text-center text-sm font-bold text-muted">
                  {t("mushaf.bookmarksEmpty")}
                </p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {bookmarkRows.map((r) => (
                    <div
                      key={r.page}
                      className="flex items-center gap-3 rounded-2xl px-3 py-2.5 transition hover:bg-surface-soft"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setBookmarksOpen(false);
                          goTo(r.page);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-3 text-right"
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gold-soft text-gold-strong">
                          <Bookmark size={15} fill="currentColor" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-black">
                            {t("mushaf.pageNumber", { page: String(r.page) })}
                          </span>
                          {r.info && (
                            <span className="block truncate text-[11px] font-bold text-muted">
                              {t("mushaf.surah", { name: r.info.surah })}
                            </span>
                          )}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => removeBookmark(r.page)}
                        aria-label={t("mushaf.bookmarkRemove")}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted ring-1 ring-line transition active:scale-95"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* AUTO-SCROLL SPEED SHEET */}
      {speedOpen && (
        <div
          ref={speedSheetRef}
          role="dialog"
          aria-modal="true"
          aria-label={t("mushaf.speedTitle")}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
          onClick={() => setSpeedOpen(false)}
        >
          <div
            className="animate-sheet-up w-full max-w-3xl rounded-t-3xl border-t border-line/70 bg-surface px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5"
            onClick={(e) => e.stopPropagation()}
            dir={locale === "ar" ? "rtl" : "ltr"}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-black">{t("mushaf.speedTitle")}</p>
                <p className="mt-0.5 text-xs font-bold text-muted">{t("mushaf.speedHint")}</p>
              </div>
              <button
                type="button"
                onClick={() => setSpeedOpen(false)}
                aria-label={t("ui.close")}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface text-muted ring-1 ring-line transition active:scale-95"
              >
                <X size={16} />
              </button>
            </div>

            <div className="mt-4 flex gap-2">
              {AUTO_SPEEDS.map(({ level, value }) => {
                const active = Math.abs(scrollSpeed - value) < 0.01;
                return (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSpeed(value)}
                    className={`flex h-12 flex-1 items-center justify-center rounded-xl text-base font-black transition active:scale-95 ${
                      active
                        ? "bg-gold text-primary-deep shadow-[0_12px_28px_-12px_rgba(177,138,62,0.7)]"
                        : "bg-surface text-muted ring-1 ring-line"
                    }`}
                  >
                    {String(level)}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-center text-[10px] font-bold text-muted">
              {t("mushaf.speedScale")}
            </p>

            <p className="mt-3 rounded-2xl bg-surface-soft px-4 py-3 text-[11px] font-bold leading-relaxed text-muted">
              {t("mushaf.speedNote")}
            </p>
          </div>
        </div>
      )}

      {/* WARD SETUP SHEET — custom page range for today's ward */}
      {setupOpen && (
        <div
          ref={setupSheetRef}
          role="dialog"
          aria-modal="true"
          aria-label={t("mushaf.wardSetupTitle")}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
          onClick={() => setSetupOpen(false)}
        >
          <div
            className="animate-sheet-up w-full max-w-3xl rounded-t-3xl border-t border-line/70 bg-surface px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5"
            onClick={(e) => e.stopPropagation()}
            dir={locale === "ar" ? "rtl" : "ltr"}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-black">{t("mushaf.wardSetupTitle")}</p>
                <p className="mt-0.5 text-xs font-bold text-muted">{t("mushaf.wardSetupHint")}</p>
              </div>
              <button
                type="button"
                onClick={() => setSetupOpen(false)}
                aria-label={t("ui.close")}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface text-muted ring-1 ring-line transition active:scale-95"
              >
                <X size={16} />
              </button>
            </div>

            <div className="mt-4 flex items-center gap-3">
              <label className="flex-1" dir={locale === "ar" ? "rtl" : "ltr"}>
                <span className="block text-xs font-black text-muted">{t("mushaf.wardFrom")}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={quran.meta?.pages ?? 604}
                  value={setupFrom}
                  onChange={(e) => setSetupFrom(e.target.value)}
                  placeholder={String(range.start)}
                  className="mt-1.5 h-12 w-full rounded-2xl bg-surface-soft px-4 text-center text-sm font-black text-ink focus:ring-2 focus:ring-gold focus:outline-none"
                />
              </label>
              <span className="-mt-4 text-sm font-black text-muted">→</span>
              <label className="flex-1" dir={locale === "ar" ? "rtl" : "ltr"}>
                <span className="block text-xs font-black text-muted">{t("mushaf.wardTo")}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={quran.meta?.pages ?? 604}
                  value={setupTo}
                  onChange={(e) => setSetupTo(e.target.value)}
                  placeholder={String(range.end)}
                  className="mt-1.5 h-12 w-full rounded-2xl bg-surface-soft px-4 text-center text-sm font-black text-ink focus:ring-2 focus:ring-gold focus:outline-none"
                />
              </label>
            </div>

            <p className="mt-3 text-[11px] font-bold text-muted">
              {t("mushaf.wardPages", {
                n: String(
                  Math.max(
                    1,
                    Math.min(quran.meta?.pages ?? 604, Number.parseInt(setupTo, 10) || range.end) -
                      Math.max(1, Number.parseInt(setupFrom, 10) || range.start) +
                      1,
                  ),
                ),
              })}
            </p>

            <div className="mt-4 flex gap-2.5">
              {customRange && (
                <button
                  type="button"
                  onClick={() => setSetupOpen(false)}
                  className="h-12 flex-1 rounded-2xl bg-surface text-sm font-black text-muted ring-1 ring-line transition active:scale-[0.98]"
                >
                  {t("ui.cancel")}
                </button>
              )}
              <button
                type="button"
                onClick={applyWardSetup}
                className="h-12 flex-1 rounded-2xl bg-gold text-sm font-black text-primary-deep shadow-[0_14px_32px_-14px_rgba(177,138,62,0.7)] transition active:scale-[0.98]"
              >
                {t("mushaf.wardStart")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
