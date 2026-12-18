/**
 * Memorisation plan (خطة الحفظ): what to memorise today, and what to review.
 *
 * The app already had a reading ward (how much to READ each day). This is the
 * other half: a small, honest schedule for MEMORISING. It is deliberately
 * simple and explainable, because a plan the user cannot understand is a plan
 * he will not follow:
 *
 *  - new memorisation walks the Quran in one fixed order from a start point,
 *    `ayahsPerDay` ayahs at a time (default: from the end of the mushaf
 *    backwards, three ayahs a day, which is how most people start);
 *  - every finished portion becomes a review unit, and comes back after
 *    1, 3, 7, 14, 30 and then 60 days — each time he marks it reviewed, the
 *    next gap grows. Nothing is "forgotten" or silently dropped;
 *  - both numbers and the direction are user settings, stored with the plan.
 *
 * Everything here is pure except `loadHifz` / `saveHifz`. Dates are local
 * calendar days (`YYYY-MM-DD`), never UTC, so "today" is his today.
 */

export const HIFZ_KEY = "ward:v2:hifz";

/** Days until the next review, indexed by how many times it has been reviewed. */
export const REVIEW_INTERVALS: readonly number[] = [1, 3, 7, 14, 30, 60];

/** Bounded history: a year of entries is plenty and cannot grow forever. */
const MAX_HISTORY = 400;

export type HifzOrder = "from-end" | "from-start";

export type HifzPlan = {
  version: 1;
  /** New ayahs to memorise per day (1..10). */
  ayahsPerDay: number;
  /** How many review units to show per day (0 = no reviews). */
  reviewsPerDay: number;
  /** "from-end" starts at An-Nas and walks backwards through the surahs. */
  order: HifzOrder;
  /** When true the plan shows nothing new and stops asking for reviews. */
  paused: boolean;
};

export type HifzCursor = { surah: number; ayah: number };

export type HifzSegment = {
  /** Stable id: the day it was learned plus its first ayah. */
  id: string;
  surah: number;
  from: number;
  to: number;
  /** Day it was memorised (YYYY-MM-DD, local). */
  learnedOn: string;
  /** Day of the last review, or null when it has never been reviewed. */
  lastReview: string | null;
  /** How many times it has been reviewed (index into REVIEW_INTERVALS). */
  strength: number;
};

export type HifzHistoryEntry = { date: string; newAyahs: number; reviewed: number };

export type HifzProgress = {
  version: 1;
  /** Next ayah to memorise. */
  cursor: HifzCursor;
  /** True once the walk reached the end of the Quran in this order. */
  finished: boolean;
  segments: HifzSegment[];
  history: HifzHistoryEntry[];
};

export type HifzState = { plan: HifzPlan; progress: HifzProgress };

/** A contiguous run of ayahs inside one surah, for display and review. */
export type HifzRange = { surah: number; from: number; to: number };

/** The chapter facts this module needs; the caller passes the dataset's own. */
export type HifzChapter = { id: number; name: string; ayahCount: number };

export function defaultHifzPlan(): HifzPlan {
  return {
    version: 1,
    ayahsPerDay: 3,
    reviewsPerDay: 10,
    order: "from-end",
    paused: false,
  };
}

export function firstCursor(order: HifzOrder): HifzCursor {
  return order === "from-end" ? { surah: 114, ayah: 1 } : { surah: 1, ayah: 1 };
}

export function defaultHifzProgress(order: HifzOrder = "from-end"): HifzProgress {
  return { version: 1, cursor: firstCursor(order), finished: false, segments: [], history: [] };
}

/** Local calendar day, not UTC: a plan follows the user's day. */
export function dayKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Whole days from `a` to `b` (both YYYY-MM-DD). Negative when b is earlier. */
export function daysBetween(a: string, b: string): number {
  const pa = Date.parse(`${a}T00:00:00`);
  const pb = Date.parse(`${b}T00:00:00`);
  if (!Number.isFinite(pa) || !Number.isFinite(pb)) return 0;
  return Math.round((pb - pa) / 86400000);
}

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** Sanitize a stored plan: unknown values fall back, never invent a schedule. */
export function sanitizePlan(raw: unknown): HifzPlan {
  const base = defaultHifzPlan();
  if (!raw || typeof raw !== "object") return base;
  const p = raw as Partial<HifzPlan>;
  return {
    version: 1,
    ayahsPerDay: clampInt(p.ayahsPerDay, 1, 10, base.ayahsPerDay),
    reviewsPerDay: clampInt(p.reviewsPerDay, 0, 40, base.reviewsPerDay),
    order: p.order === "from-start" ? "from-start" : "from-end",
    paused: p.paused === true,
  };
}

function sanitizeCursor(raw: unknown, chapters: HifzChapter[]): HifzCursor {
  const c = raw as Partial<HifzCursor> | null;
  const surah = clampInt(c?.surah, 1, 114, 114);
  const chapter = chapters.find((ch) => ch.id === surah);
  const maxAyah = chapter ? chapter.ayahCount : 286;
  return { surah, ayah: clampInt(c?.ayah, 1, maxAyah, 1) };
}

function sanitizeSegments(raw: unknown, chapters: HifzChapter[]): HifzSegment[] {
  if (!Array.isArray(raw)) return [];
  const out: HifzSegment[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const s = entry as Partial<HifzSegment>;
    const surah = clampInt(s.surah, 1, 114, 0);
    const chapter = chapters.find((ch) => ch.id === surah);
    /* With no dataset loaded yet the stored segments are still ours; keep them
       rather than dropping a review history built over months. */
    if (!chapter && chapters.length > 0) continue;
    const maxAyah = chapter ? chapter.ayahCount : 286;
    /* Validate before clamping: clamping an inverted range would silently turn
       bad data into a one-ayah portion he never memorised. */
    const from = clampInt(s.from, 1, maxAyah, 0);
    const to = clampInt(s.to, 1, maxAyah, 0);
    if (from < 1 || to < from) continue;
    const learnedOn = typeof s.learnedOn === "string" ? s.learnedOn.slice(0, 10) : dayKey();
    out.push({
      id: typeof s.id === "string" && s.id ? s.id : `${learnedOn}-${surah}:${from}`,
      surah,
      from,
      to,
      learnedOn,
      lastReview:
        typeof s.lastReview === "string" && s.lastReview ? s.lastReview.slice(0, 10) : null,
      strength: clampInt(s.strength, 0, REVIEW_INTERVALS.length - 1, 0),
    });
  }
  return out;
}

export function sanitizeProgress(raw: unknown, chapters: HifzChapter[]): HifzProgress {
  const base = defaultHifzProgress();
  if (!raw || typeof raw !== "object") return base;
  const p = raw as Partial<HifzProgress>;
  const history: HifzHistoryEntry[] = Array.isArray(p.history)
    ? p.history
        .filter((h): h is HifzHistoryEntry => !!h && typeof h === "object")
        .map((h) => ({
          date: typeof h.date === "string" ? h.date.slice(0, 10) : "",
          newAyahs: clampInt(h.newAyahs, 0, 1000, 0),
          reviewed: clampInt(h.reviewed, 0, 1000, 0),
        }))
        .filter((h) => h.date.length === 10)
        .slice(-MAX_HISTORY)
    : [];
  return {
    version: 1,
    cursor: sanitizeCursor(p.cursor, chapters),
    finished: p.finished === true,
    segments: sanitizeSegments(p.segments, chapters),
    history,
  };
}

export function loadHifz(chapters: HifzChapter[]): HifzState {
  const fallback: HifzState = { plan: defaultHifzPlan(), progress: defaultHifzProgress() };
  try {
    const raw = localStorage.getItem(HIFZ_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<HifzState>;
    if (!parsed || typeof parsed !== "object") return fallback;
    const plan = sanitizePlan(parsed.plan);
    return { plan, progress: sanitizeProgress(parsed.progress, chapters) };
  } catch {
    return fallback;
  }
}

export function saveHifz(state: HifzState): void {
  try {
    localStorage.setItem(HIFZ_KEY, JSON.stringify(state));
  } catch {
    /* storage is best-effort */
  }
}

/**
 * The next ayah in the plan's order, or null at the end of the Quran.
 *
 * "from-end" walks the surahs downwards (114 → 1) with the ayahs ascending
 * inside each one; "from-start" is the same walk the other way round. Both
 * stop at the ends of the Quran instead of wrapping, so a finished plan can
 * never quietly restart.
 */
export function stepCursor(
  cursor: HifzCursor,
  order: HifzOrder,
  chapters: HifzChapter[],
): HifzCursor | null {
  const chapter = chapters.find((c) => c.id === cursor.surah);
  if (!chapter) return null;
  if (cursor.ayah < chapter.ayahCount) return { surah: cursor.surah, ayah: cursor.ayah + 1 };
  const nextSurah = order === "from-end" ? cursor.surah - 1 : cursor.surah + 1;
  if (nextSurah < 1 || nextSurah > 114) return null;
  const next = chapters.find((c) => c.id === nextSurah);
  if (!next) return null;
  return { surah: nextSurah, ayah: 1 };
}

/** The next `ayahsPerDay` ayahs, without mutating anything. */
export function nextAyahs(
  progress: HifzProgress,
  plan: HifzPlan,
  chapters: HifzChapter[],
): HifzCursor[] {
  if (plan.paused || progress.finished) return [];
  const out: HifzCursor[] = [];
  let cursor: HifzCursor | null = progress.cursor;
  while (cursor && out.length < plan.ayahsPerDay) {
    out.push(cursor);
    cursor = stepCursor(cursor, plan.order, chapters);
  }
  return out;
}

/** Group consecutive ayahs of the same surah into display ranges. */
export function groupAyahs(refs: HifzCursor[]): HifzRange[] {
  const out: HifzRange[] = [];
  for (const ref of refs) {
    const last = out[out.length - 1];
    if (last && last.surah === ref.surah && ref.ayah === last.to + 1) last.to = ref.ayah;
    else out.push({ surah: ref.surah, from: ref.ayah, to: ref.ayah });
  }
  return out;
}

/** A review unit is due when its interval has passed since it was last seen. */
export function dueOn(segment: HifzSegment, today: string): boolean {
  const anchor = segment.lastReview ?? segment.learnedOn;
  const interval = REVIEW_INTERVALS[Math.min(segment.strength, REVIEW_INTERVALS.length - 1)];
  return daysBetween(anchor, today) >= interval;
}

/** Review units due today, most overdue first. */
export function dueSegments(
  progress: HifzProgress,
  plan: HifzPlan,
  today: string,
  limit = plan.reviewsPerDay,
): HifzSegment[] {
  if (plan.paused || limit <= 0) return [];
  return progress.segments
    .filter((s) => dueOn(s, today))
    .sort((a, b) => {
      const aa = a.lastReview ?? a.learnedOn;
      const bb = b.lastReview ?? b.learnedOn;
      return aa.localeCompare(bb);
    })
    .slice(0, limit);
}

function withHistory(progress: HifzProgress, date: string, patch: Partial<HifzHistoryEntry>) {
  const history = [...progress.history];
  const idx = history.findIndex((h) => h.date === date);
  if (idx >= 0) history[idx] = { ...history[idx], ...patch };
  else history.push({ date, newAyahs: 0, reviewed: 0, ...patch });
  return history.slice(-MAX_HISTORY);
}

/** Consecutive days with any memorisation or review.
 *
 * Counting starts today, or yesterday when today has no entry yet, so an
 * evening that has not begun yet never reads as a broken streak. A gap of one
 * full day ends it. */
export function hifzStreak(progress: HifzProgress, today: string = dayKey()): number {
  const active = new Set(
    progress.history.filter((h) => h.newAyahs > 0 || h.reviewed > 0).map((h) => h.date),
  );
  if (active.size === 0) return 0;
  const cursor = new Date(`${today}T12:00:00`);
  if (!active.has(today)) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (active.has(dayKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function doneNewToday(progress: HifzProgress, today: string): boolean {
  return progress.history.some((h) => h.date === today && h.newAyahs > 0);
}

/**
 * Record today's new memorisation: one review unit per contiguous range, and
 * the cursor moves past it. Idempotent per day — pressing twice cannot double
 * the load or skip ayahs twice.
 */
export function completeNew(
  state: HifzState,
  chapters: HifzChapter[],
  today: string,
): HifzState {
  const { plan, progress } = state;
  if (plan.paused || doneNewToday(progress, today)) return state;
  const refs = nextAyahs(progress, plan, chapters);
  if (refs.length === 0) return state;
  const groups = groupAyahs(refs);
  const segments: HifzSegment[] = [
    ...progress.segments,
    ...groups.map((g) => ({
      id: `${today}-${g.surah}:${g.from}`,
      surah: g.surah,
      from: g.from,
      to: g.to,
      learnedOn: today,
      lastReview: null,
      strength: 0,
    })),
  ];
  let cursor = progress.cursor;
  let finished = false;
  for (let i = 0; i < refs.length; i++) {
    const next = stepCursor(cursor, plan.order, chapters);
    if (!next) {
      // The walk reached the end of the Quran: keep the last ayah as the
      // cursor and stop offering new portions.
      finished = true;
      break;
    }
    cursor = next;
  }
  return {
    plan,
    progress: {
      ...progress,
      cursor,
      finished,
      segments,
      history: withHistory(progress, today, { newAyahs: refs.length }),
    },
  };
}

/** Mark one review unit as reviewed today: it comes back later, never sooner. */
export function markReviewed(progress: HifzProgress, id: string, today: string): HifzProgress {
  const segments = progress.segments.map((s) =>
    s.id === id
      ? {
          ...s,
          lastReview: today,
          strength: Math.min(s.strength + 1, REVIEW_INTERVALS.length - 1),
        }
      : s,
  );
  return {
    ...progress,
    segments,
    history: withHistory(progress, today, {
      reviewed: (progress.history.find((h) => h.date === today)?.reviewed ?? 0) + 1,
    }),
  };
}

export type HifzToday = {
  /** Ayahs to memorise today (empty when done, paused, or finished). */
  newRefs: HifzCursor[];
  /** Those ayahs grouped into printed ranges. */
  newGroups: HifzRange[];
  /** Review units due today, most overdue first. */
  due: HifzSegment[];
  /** True once today's portion has been recorded. */
  newDone: boolean;
  /** True when the cursor has reached the end of the Quran in this order. */
  finished: boolean;
};

export function todayView(
  state: HifzState,
  chapters: HifzChapter[],
  today: string,
): HifzToday {
  const { plan, progress } = state;
  const newDone = doneNewToday(progress, today);
  const newRefs = newDone ? [] : nextAyahs(progress, plan, chapters);
  const lastRef = newRefs[newRefs.length - 1];
  return {
    newRefs,
    newGroups: groupAyahs(newRefs),
    due: dueSegments(progress, plan, today),
    newDone,
    finished: progress.finished || (!!lastRef && stepCursor(lastRef, plan.order, chapters) === null),
  };
}

/** Total ayahs memorised so far (segments never overlap by construction). */
export function memorizedCount(progress: HifzProgress): number {
  return progress.segments.reduce((sum, s) => sum + (s.to - s.from + 1), 0);
}
