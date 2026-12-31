/**
 * Share a verse (or the day's ward) as a generated PNG card.
 *
 * The app already had three text-only `navigator.share` call sites. Those stay
 * the fallback; this adds the image share on top, using the same ladder:
 * image -> text -> clipboard.
 *
 * Canvas notes:
 *  - `ctx.font` cannot take a CSS variable, and both app fonts are declared
 *    through one (`next/font` sets only `--font-*`). So the family name is
 *    resolved by measuring a probe element and reading the computed value back.
 *  - The font must be *loaded*, not merely named. Drawing before the face is
 *    ready silently produces fallback glyphs, which for Arabic means wrong
 *    shaping — the exact mojibake-looking corruption this file must not cause.
 *  - Arabic shaping and bidi are handled by the canvas itself; only the
 *    direction needs setting.
 */

import { Capacitor } from "@capacitor/core"
import { Directory, Filesystem } from "@capacitor/filesystem"
import { Share } from "@capacitor/share"

export type ShareCardTheme = "light" | "dark";

/** The two shapes the app offers: a 9:16 story and a 1:1 square post. */
export type VerseCardSize = "story" | "square";

const CARD_SIZES: Record<VerseCardSize, { w: number; h: number }> = {
  story: { w: 1080, h: 1920 },
  square: { w: 1080, h: 1080 },
};

export type VerseCardInput = {
  /** Uthmani verse text. */
  text: string;
  /** Already-resolved, human-readable reference, e.g. "Al-Baqarah · 2:255". */
  reference: string;
  /** Small line above the verse, e.g. "Verse of the day". */
  eyebrow?: string;
  /** Bottom-left caption, typically the app name. */
  appName: string;
  theme?: ShareCardTheme;
  /** Story (9:16) or square (1:1). Square when omitted. */
  size?: VerseCardSize;
};

const WIDTH = 1080;
/** 4:5 — the shape social platforms crop least aggressively. */
const MAX_HEIGHT = 1350;

type Palette = {
  bg: string;
  bgEdge: string;
  frame: string;
  eyebrow: string;
  verse: string;
  reference: string;
  appName: string;
};

const LIGHT: Palette = {
  bg: "#fdfaf3",
  bgEdge: "#f3ead6",
  frame: "#c9a961",
  eyebrow: "#9a7b32",
  verse: "#0e2b21",
  reference: "#5c6b63",
  appName: "#8a7340",
};

const DARK: Palette = {
  bg: "#0e2b21",
  bgEdge: "#081c15",
  frame: "#b18a3e",
  eyebrow: "#d9b96a",
  verse: "#f6f1e4",
  reference: "#a9b8b0",
  appName: "#c8ab72",
};

/**
 * The card wears the palette the app is showing right now, not a fixed cream.
 *
 * The tokens live on :root[data-palette], so they can be read straight off the
 * document: whatever accent the reader picked (rose, mauve, olive, night) and
 * whichever mode is on, the shared image matches the screen it came from. The
 * hard-coded palettes below stay as the fallback for a browser that reports
 * nothing.
 */
function themePalette(fallback: Palette): Palette {
  if (typeof document === "undefined") return fallback;
  try {
    const cs = getComputedStyle(document.documentElement);
    const v = (name: string, fb: string) => cs.getPropertyValue(name).trim() || fb;
    return {
      bg: v("--surface", fallback.bg),
      bgEdge: v("--surface-2", fallback.bgEdge),
      frame: v("--gold-strong", fallback.frame),
      eyebrow: v("--primary", fallback.eyebrow),
      verse: v("--ink", fallback.verse),
      reference: v("--muted", fallback.reference),
      appName: v("--gold-strong", fallback.appName),
    };
  } catch {
    return fallback;
  }
}

/**
 * Resolve a `--font-*` variable to a concrete font-family list.
 *
 * Reads the computed style back off a throwaway element instead of hard-coding
 * the generated family name, which changes when the `next/font` call changes.
 */
function resolveFontFamily(cssVar: string): string {
  const probe = document.createElement("span");
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  probe.style.fontFamily = `var(${cssVar})`;
  probe.textContent = "x";
  document.body.appendChild(probe);
  const family = getComputedStyle(probe).fontFamily;
  probe.remove();
  return family && family !== "serif" ? family : "serif";
}

/** How long the card may wait for its faces before it is drawn anyway. */
const FONT_BUDGET_MS = 1200;

/** A promise that settles after `ms`, used only to bound another wait. */
function after(ms: number): Promise<null> {
  return new Promise<null>((resolve) => setTimeout(() => resolve(null), ms));
}

/**
 * Force the faces to be ready before any text is measured or drawn.
 *
 * Every wait here is bounded. On an Android WebView a font request can stay
 * pending for good -- the face is served from the app bundle, the request never
 * settles, and a plain `await` on it left the share sheet stuck on its
 * generating state with no card and no error. `Promise.allSettled` keeps one
 * slow family from blocking the others, and the race guarantees the card is
 * drawn with whatever is ready inside the budget. Arabic shaping stays correct
 * on the fallback face; only the letterform differs.
 */
async function ensureFontsLoaded(families: string[]): Promise<void> {
  if (typeof document === "undefined" || !("fonts" in document)) return;
  const loading = (async () => {
    try {
      await Promise.allSettled(
        families.flatMap((family) => [
          document.fonts.load(`400 40px ${family}`),
          document.fonts.load(`700 24px ${family}`),
          document.fonts.load(`800 30px ${family}`),
        ])
      );
      await document.fonts.ready;
    } catch {
      // best-effort: drawing with a fallback face is better than not sharing
    }
  })();
  await Promise.race([loading, after(FONT_BUDGET_MS)]);
}

/** Greedy word wrap. Arabic breaks on spaces, and the canvas measures the
    already-shaped run, so per-word measurement is reliable. */
function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !line) {
      line = candidate;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * The face the verse is set in on the card.
 *
 * The screen uses the bundled Amiri Quran face, and it stays the screen's. On
 * a canvas, Chrome rotates the glyphs of that face once the size passes a few
 * dozen pixels — the words come out stacked and turned on their side, which is
 * what a short ayah needs to fill the frame. Measured on this build: fine at
 * 60px, rotated at 160px and at 380px, with both Amiri faces; the bundled
 * Lateef (SIL, made for Quranic Arabic, already used for surah names) draws the
 * same verse upright and sharp at any size. So the card is set in Lateef.
 */
async function render(
  ctx: CanvasRenderingContext2D,
  input: VerseCardInput,
  palettes: { quran: string; ui: string; verse: string }
): Promise<HTMLCanvasElement> {
  const dark = input.theme === "dark";
  const p = themePalette(dark ? DARK : LIGHT);
  const box = CARD_SIZES[input.size ?? "square"];
  const WIDTH = box.w;
  const HEIGHT = box.h;

  /* A story is read at arm's length on a phone, so it carries a tighter side
     margin than the square: the extra width is what lets a short ayah grow to
     three big lines instead of four small ones. */
  const PAD = input.size === "story" ? 72 : 96;
  const inner = WIDTH - PAD * 2;
  const LINE_GAP = 1.45;
  /* Bands: eyebrow + rule above, the app name below. The verse and its
     reference travel together as one group, centred in what is left, so a
     short ayah fills the frame instead of floating in the middle of it. */
  const BAND_TOP = input.eyebrow ? 270 : 200;
  const BAND_BOTTOM = HEIGHT - 170;
  const BAND_H = BAND_BOTTOM - BAND_TOP;
  const REF_GAP = 72;
  const REF_H = 40;

  const measure = document.createElement("canvas").getContext("2d");
  let fontSize = 56;
  let lines: string[] = [];
  let lineHeight = 0;

  if (measure) {
    measure.direction = "rtl";
    /* Largest size that still fits, so a short ayah takes most of the frame:
       on a story that means the verse alone fills ~60-70% of the height. */
    const ladder =
      input.size === "story"
        ? [380, 360, 340, 310, 280, 250, 220, 195, 170, 150, 132, 116, 100, 88, 76, 64, 54, 44, 36, 30]
        : [220, 200, 180, 162, 146, 132, 120, 110, 100, 90, 82, 74, 66, 58, 50, 44, 38, 32, 28];
    for (const candidate of ladder) {
      measure.font = `400 ${candidate}px ${palettes.verse}`;
      const wrapped = wrapLines(measure, input.text, inner);
      const lh = candidate * LINE_GAP;
      const need = lh * wrapped.length + REF_GAP + REF_H;
      if (need <= BAND_H || candidate === ladder[ladder.length - 1]) {
        fontSize = candidate;
        lines = wrapped;
        lineHeight = lh;
        break;
      }
    }
    if (!lines.length) {
      measure.font = `400 ${fontSize}px ${palettes.verse}`;
      lines = wrapLines(measure, input.text, inner);
      lineHeight = fontSize * LINE_GAP;
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;

  const g = canvas.getContext("2d");
  if (!g) throw new Error("canvas 2d unavailable");

  // Background wash.
  const bg = g.createLinearGradient(0, 0, WIDTH, HEIGHT);
  bg.addColorStop(0, p.bg);
  bg.addColorStop(1, p.bgEdge);
  g.fillStyle = bg;
  g.fillRect(0, 0, WIDTH, HEIGHT);

  // Inner frame.
  g.strokeStyle = p.frame;
  g.lineWidth = 3;
  roundRect(g, 44, 44, WIDTH - 88, HEIGHT - 88, 28);
  g.stroke();
  g.globalAlpha = 0.35;
  roundRect(g, 58, 58, WIDTH - 116, HEIGHT - 116, 20);
  g.stroke();
  g.globalAlpha = 1;

  g.textAlign = "center";
  g.direction = "rtl";

  let y = 150;
  if (input.eyebrow) {
    g.font = `700 26px ${palettes.ui}`;
    g.fillStyle = p.eyebrow;
    g.fillText(input.eyebrow, WIDTH / 2, y);
    y += 60;
  }

  // Decorative rule.
  g.strokeStyle = p.frame;
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(WIDTH / 2 - 70, y - 24);
  g.lineTo(WIDTH / 2 + 70, y - 24);
  g.stroke();

  // The verse and its reference, centred together.
  const block = lineHeight * lines.length;
  const group = block + REF_GAP + REF_H;
  const startY = BAND_TOP + Math.max(0, (BAND_H - group) / 2);
  g.font = `400 ${fontSize}px ${palettes.verse}`;
  g.fillStyle = p.verse;
  lines.forEach((line, i) => {
    g.fillText(line, WIDTH / 2, startY + lineHeight * (i + 1) - lineHeight * 0.3);
  });

  // Reference: surah name and ayah number, right under the verse.
  g.font = `800 38px ${palettes.ui}`;
  g.fillStyle = p.reference;
  g.fillText(input.reference, WIDTH / 2, startY + block + REF_GAP);

  // Footer.
  g.font = `700 26px ${palettes.ui}`;
  g.fillStyle = p.appName;
  g.fillText(input.appName, WIDTH / 2, HEIGHT - 96);

  return canvas;
}

/**
 * An ASCII file name for a generated card.
 *
 * The name has to survive two hops that both read it as data, not as a label:
 * the native filesystem write and Android's share intent (which takes the MIME
 * type from the extension). Arabic letters in the name broke the second hop.
 */
function cardFileName(prefix: string): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${prefix}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(
    d.getHours()
  )}${p(d.getMinutes())}${p(d.getSeconds())}.png`;
}

/**
 * Build the PNG. Returns null when the environment cannot produce one, so the
 * caller can drop to the text share instead of failing.
 */
export async function createVerseCard(input: VerseCardInput): Promise<File | null> {
  if (typeof document === "undefined") return null;
  const quran = resolveFontFamily("--font-quran-var");
  const verse = resolveFontFamily("--font-ruqaa-var");
  const ui = resolveFontFamily("--font-cairo");
  await ensureFontsLoaded([quran, verse, ui]);
  try {
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return null;
    const canvas = await render(ctx, input, { quran, verse, ui });
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/png")
    );
    if (!blob) return null;
    /* The name is deliberately ASCII. It travels through the native filesystem
       and then through Android's share intent, which reads the MIME type from
       the extension: a name carrying Arabic letters made that lookup fail, so
       the intent went out as a generic binary instead of image/png. */
    return new File([blob], cardFileName("wardi-verse"), { type: "image/png" });
  } catch {
    return null;
  }
}

/**
 * The same card as a data URL, for the picker's live preview.
 *
 * The picker shows the real card, not a placeholder: what the reader sees in
 * the box is exactly what gets shared, in the palette and with the type size
 * the card will use.
 */
export async function createVerseCardUrl(input: VerseCardInput): Promise<string | null> {
  if (typeof document === "undefined") return null;
  const quran = resolveFontFamily("--font-quran-var");
  const verse = resolveFontFamily("--font-ruqaa-var");
  const ui = resolveFontFamily("--font-cairo");
  await ensureFontsLoaded([quran, verse, ui]);
  try {
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return null;
    const canvas = await render(ctx, input, { quran, verse, ui });
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}

/**
 * Share the card as an image, falling back to `onFallback` (a text share) when
 * the platform has no file share — most notably the in-app WebView.
 */
/** How long the WebView share may stay silent before we fall back to text. */
const SHARE_TIMEOUT_MS = 8000;
/**
 * The whole share, from the first pixel to the chooser opening.
 *
 * This is the sheet's guarantee that it can never sit on its generating state:
 * whatever stalls below -- fonts, the canvas, the filesystem write, the native
 * bridge -- the reader gets either the chooser or the text share within this
 * budget, and the sheet closes.
 */
const SHARE_DEADLINE_MS = 12000;
/** A text fallback may not hold the sheet either. */
const FALLBACK_TIMEOUT_MS = 6000;

/** What a share attempt actually produced, for the sheet to report honestly. */
export type ShareOutcome = "image" | "text" | "canceled";

/**
 * Run the caller's text share, swallowing a failure of the fallback itself.
 *
 * It is bounded on purpose. The fallback ends in `navigator.share`, which on an
 * Android WebView reports support and then never settles — the exact reason the
 * sheet used to stay on «سيتم…»: the 12-second guard awaited this call, so the
 * thing meant to rescue the screen hung in the same place as the thing it was
 * rescuing.
 */
async function safeFallback(onFallback: () => Promise<void>): Promise<void> {
  try {
    await withTimeout(onFallback(), FALLBACK_TIMEOUT_MS);
    trace("fallback:ok");
  } catch {
    trace("fallback:timeout");
  }
}

/** The last native failure, kept so the UI can show a reason instead of nothing. */
let lastNativeError: string | null = null;

/**
 * Where the last share actually stopped, in order.
 *
 * The bug this answers: the sheet sat on «سيتم…» with no image and no reason.
 * Every step now records itself, so the reader's screen can say which one
 * stalled instead of a debugger being needed on the device.
 */
let shareTrace: string[] = [];

function trace(step: string): void {
  shareTrace.push(step);
  if (shareTrace.length > 12) shareTrace.shift();
}

/** The reason the last share fell back to text, with the steps behind it. */
export function lastShareError(): string | null {
  if (!lastNativeError && shareTrace.length === 0) return null;
  const steps = shareTrace.join(" → ");
  return [lastNativeError, steps].filter(Boolean).join(" · ").slice(0, 220);
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("share timed out")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error || new Error("read failed"));
    reader.onload = () => {
      const result = String(reader.result || "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(blob);
  });
}

/**
 * Share the card through the native Android bridge.
 *
 * The WebView's own `navigator.share({ files })` reports that it can share a
 * file and then never settles on Android, which left the sheet stuck on
 * "generating" forever. Writing the PNG to the cache and handing its URI to the
 * native share sheet is the path that actually opens the chooser.
 *
 * The three outcomes are kept apart on purpose: a dismissed chooser is the
 * reader's decision and must not be answered with a text share they did not
 * ask for, while a real failure has to fall through to the text path.
 */
async function shareCardNatively(
  file: File,
  title: string
): Promise<"shared" | "canceled" | "unavailable"> {
  if (!Capacitor.isNativePlatform()) return "unavailable";
  try {
    const can = await Share.canShare().catch(() => ({ value: true }));
    if (can && can.value === false) {
      lastNativeError = "canShare:false";
      return "unavailable";
    }
    const data = await blobToBase64(file);
    const path = cardFileName("wardi-card");
    await Filesystem.writeFile({ path, data, directory: Directory.Cache, recursive: true });
    const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache });
    await Share.share({ title, text: title, files: [uri], dialogTitle: title });
    lastNativeError = null;
    return "shared";
  } catch (err) {
    const message = String((err as { message?: string })?.message || err);
    if (/cancel/i.test(message)) return "canceled";
    lastNativeError = message.slice(0, 120);
    return "unavailable";
  }
}

export async function shareVerseCard(
  input: VerseCardInput,
  onFallback: () => Promise<void>
): Promise<ShareOutcome> {
  shareTrace = [];
  trace(`start:${input.size ?? "square"}`);
  const attempt = (async (): Promise<ShareOutcome> => {
    try {
      const file = await createVerseCard(input);
      trace(file ? "card:ok" : "card:null");
      if (!file) {
        lastNativeError = "card:null";
        await safeFallback(onFallback);
        return "text";
      }
      const native = await shareCardNatively(file, input.reference);
      trace(`native:${native}`);
      if (native === "shared") return "image";
      if (native === "canceled") return "canceled";
      const nav = navigator as Navigator & {
        canShare?: (data: ShareData) => boolean;
        share?: (data: ShareData) => Promise<void>;
      };
      if (nav.share && nav.canShare?.({ files: [file] })) {
        await withTimeout(nav.share({ files: [file], title: input.reference }), SHARE_TIMEOUT_MS);
        trace("webshare:ok");
        return "image";
      }
      trace("webshare:unavailable");
    } catch (err) {
      lastNativeError = String((err as { message?: string })?.message || err).slice(0, 120);
    }
    await safeFallback(onFallback);
    return "text";
  })();

  /* The deadline is a guard, not a race to win: when it fires the reader still
     gets the text share, and the sheet is told the image did not happen. */
  return Promise.race([
    attempt,
    after(SHARE_DEADLINE_MS).then(() => {
      /* Deliberately not awaited: the guard exists so the sheet always gets an
         answer, and awaiting the fallback here is what kept it stuck. */
      lastNativeError = "deadline";
      trace("deadline");
      void safeFallback(onFallback);
      return "text" as ShareOutcome;
    }),
  ]);
}

export type WeekCardInput = {
  /** Four pre-localized stat cells, e.g. { label: "pages", value: "120" }. */
  rows: { label: string; value: string }[];
  headline: string;
  subline: string;
  appName: string;
  rtl?: boolean;
  theme?: ShareCardTheme;
};

function renderWeek(
  input: WeekCardInput,
  palettes: { quran: string; ui: string }
): HTMLCanvasElement {
  const p = input.theme === "dark" ? DARK : LIGHT;
  // Header block ends at y = 170 + 64 + 64; the 2x2 grid starts 70 below it.
  // Height follows the grid bottom so the card has no empty lower third.
  const height = 298 + 70 + 2 * 250 + 28 + 172;
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = height;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("canvas 2d unavailable");

  const bg = g.createLinearGradient(0, 0, WIDTH, height);
  bg.addColorStop(0, p.bg);
  bg.addColorStop(1, p.bgEdge);
  g.fillStyle = bg;
  g.fillRect(0, 0, WIDTH, height);

  g.strokeStyle = p.frame;
  g.lineWidth = 3;
  roundRect(g, 44, 44, WIDTH - 88, height - 88, 28);
  g.stroke();
  g.globalAlpha = 0.35;
  roundRect(g, 58, 58, WIDTH - 116, height - 116, 20);
  g.stroke();
  g.globalAlpha = 1;

  g.textAlign = "center";
  g.direction = input.rtl === false ? "ltr" : "rtl";

  let y = 170;
  g.font = `800 64px ${palettes.ui}`;
  g.fillStyle = p.verse;
  g.fillText(input.headline, WIDTH / 2, y);
  y += 64;
  g.font = `700 30px ${palettes.ui}`;
  g.fillStyle = p.eyebrow;
  g.fillText(input.subline, WIDTH / 2, y);

  // 2x2 stat cells.
  const gap = 28;
  const cellW = (WIDTH - 88 - 58 * 2 - gap) / 2;
  const cellH = 250;
  const x0 = 44 + 58;
  const cy = y + 70;
  input.rows.slice(0, 4).forEach((row, i) => {
    const col = i % 2;
    const rowi = Math.floor(i / 2);
    // In RTL the first cell sits on the right.
    const rtl = g.direction === "rtl";
    const cx = x0 + (rtl ? (1 - col) : col) * (cellW + gap);
    const cyy = cy + rowi * (cellH + gap);
    g.fillStyle = p.bgEdge;
    roundRect(g, cx, cyy, cellW, cellH, 24);
    g.fill();
    g.font = `800 84px ${palettes.ui}`;
    g.fillStyle = p.verse;
    g.fillText(row.value, cx + cellW / 2, cyy + 140);
    g.font = `700 30px ${palettes.ui}`;
    g.fillStyle = p.reference;
    g.fillText(row.label, cx + cellW / 2, cyy + 200);
  });

  g.font = `700 24px ${palettes.ui}`;
  g.fillStyle = p.appName;
  g.fillText(input.appName, WIDTH / 2, height - 96);
  return canvas;
}

/** Build the weekly-report PNG. Null when the environment cannot produce one. */
export async function createWeekCard(input: WeekCardInput): Promise<File | null> {
  if (typeof document === "undefined") return null;
  const ui = resolveFontFamily("--font-cairo");
  await ensureFontsLoaded([ui]);
  try {
    const canvas = renderWeek(input, { quran: ui, ui });
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/png")
    );
    if (!blob) return null;
    return new File([blob], "wardi-week.png", { type: "image/png" });
  } catch {
    return null;
  }
}

/** Share the weekly card as an image, falling back to `onFallback`. */
export async function shareWeekCard(
  input: WeekCardInput,
  onFallback: () => Promise<void>
): Promise<ShareOutcome> {
  try {
    const file = await createWeekCard(input);
    if (!file) {
      await safeFallback(onFallback);
      return "text";
    }
    const native = await shareCardNatively(file, input.headline);
    if (native === "shared") return "image";
    if (native === "canceled") return "canceled";
    const nav = navigator as Navigator & {
      canShare?: (data: ShareData) => boolean;
      share?: (data: ShareData) => Promise<void>;
    };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      await nav.share({ files: [file], title: input.headline });
      return "image";
    }
  } catch {
    // fall through to the text path
  }
  await safeFallback(onFallback);
  return "text";
}