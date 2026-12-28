/**
 * A manual shift on each prayer time.
 *
 * The calculated time is the mosque-independent one: the sun's angle at a set
 * degree. A mosque announces a few minutes either side of it, and a reader who
 * follows his mosque wants the app to agree with the building he prays in --
 * otherwise the app's "next prayer" countdown is wrong five times a day.
 *
 * The offsets live in their own key rather than in PrayerSettings because
 * `computePrayerTimes` applies them, and PrayerSettings imports from the prayer
 * module -- reading them from there would be a cycle. Keeping them separate
 * also means the widget, the silent-mode window and the notification scheduler
 * all shift together, because they all go through `computePrayerTimes`.
 */

import type { PrayerId, PrayerTimes } from "./prayer";

/* The order is repeated here rather than imported, so this module stays free of
   a runtime edge back to the prayer module that calls it. */
const ORDER: PrayerId[] = ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"];

const KEY = "ward:v2:prayer-offsets";

/** Minutes added to each prayer, in the range the UI offers. */
export const OFFSET_LIMIT = 30;
export const OFFSET_STEP = 5;

export type PrayerOffsets = Record<PrayerId, number>;

export const NO_OFFSETS: PrayerOffsets = {
  fajr: 0,
  sunrise: 0,
  dhuhr: 0,
  asr: 0,
  maghrib: 0,
  isha: 0,
};

function clamp(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const stepped = Math.round(value / OFFSET_STEP) * OFFSET_STEP;
  return Math.max(-OFFSET_LIMIT, Math.min(OFFSET_LIMIT, stepped));
}

export function loadOffsets(): PrayerOffsets {
  if (typeof window === "undefined") return { ...NO_OFFSETS };
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return { ...NO_OFFSETS };
    const parsed = JSON.parse(raw) as Partial<PrayerOffsets>;
    const out: PrayerOffsets = { ...NO_OFFSETS };
    for (const id of ORDER) {
      const value = parsed?.[id];
      if (typeof value === "number") out[id] = clamp(value);
    }
    return out;
  } catch {
    return { ...NO_OFFSETS };
  }
}

export function saveOffsets(offsets: PrayerOffsets): void {
  if (typeof window === "undefined") return;
  try {
    const clean: PrayerOffsets = { ...NO_OFFSETS };
    for (const id of ORDER) clean[id] = clamp(offsets[id] ?? 0);
    window.localStorage.setItem(KEY, JSON.stringify(clean));
  } catch {
    // storage best-effort: an unshifted time is better than a broken screen
  }
}

/** Shift every time by its own offset. Returns the same object when all are 0. */
export function applyOffsets(times: PrayerTimes, offsets: PrayerOffsets): PrayerTimes {
  let changed = false;
  for (const id of ORDER) {
    if (offsets[id]) {
      changed = true;
      break;
    }
  }
  if (!changed) return times;
  const out = { ...times };
  for (const id of ORDER) {
    const shift = offsets[id] ?? 0;
    if (shift) out[id] = new Date(times[id].getTime() + shift * 60_000);
  }
  return out;
}
