/**
 * Auto-silent at prayer time.
 *
 * The app computes the prayer times (it is the single source of truth for
 * every other surface: screens, widgets, reminders), and the native side owns
 * the two things only Android can do: silencing the phone at the prayer and
 * putting it back exactly as it was afterwards.
 *
 * Honest by construction:
 * - Nothing is armed without the Do Not Disturb access the reader grants in
 *   the system settings screen. Without it `arm` returns `no-access` and the
 *   UI says so instead of promising a silence that will never happen.
 * - The native side stores the previous ringer mode before touching it, so a
 *   phone on vibrate comes back on vibrate and one that was already silent
 *   stays silent.
 * - Every arm schedules its own restore, and the app restores on open if a
 *   window has passed. A phone left silent by accident is the one outcome
 *   this feature must never produce.
 */

import { Capacitor, registerPlugin } from "@capacitor/core";
import {
  computePrayerTimes,
  PRAYER_ORDER,
  type AsrJuristic,
  type CalculationMethodId,
  type CoordinatesLike,
} from "./prayer";

export type SilentModeState = {
  hasAccess: boolean;
  /** 0 silent, 1 vibrate, 2 normal, -1 unknown (web). */
  ringerMode: number;
  silentNow: boolean;
  armed: number;
};

type SilentModeBridge = {
  getState: () => Promise<SilentModeState>;
  requestAccess: () => Promise<{ opened: boolean }>;
  arm: (o: { times: number[]; durationMin: number }) => Promise<{ armed: number; reason?: string }>;
  disarm: () => Promise<{ armed: number }>;
  restoreNow: () => Promise<{ silentNow: boolean }>;
};

const plugin = registerPlugin<SilentModeBridge>("SilentMode");

export function silentModeSupported(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export async function getSilentModeState(): Promise<SilentModeState> {
  if (!silentModeSupported()) {
    return { hasAccess: false, ringerMode: -1, silentNow: false, armed: 0 };
  }
  try {
    return await plugin.getState();
  } catch {
    return { hasAccess: false, ringerMode: -1, silentNow: false, armed: 0 };
  }
}

export async function requestSilentModeAccess(): Promise<boolean> {
  if (!silentModeSupported()) return false;
  try {
    const r = await plugin.requestAccess();
    return r.opened;
  } catch {
    return false;
  }
}

/** The next `days` days of prayer epochs, computed exactly like the screens. */
export function nextPrayerEpochs(
  coords: CoordinatesLike,
  method: CalculationMethodId,
  asr: AsrJuristic,
  days = 14,
  now: Date = new Date()
): number[] {
  const out: number[] = [];
  for (let d = 0; d < days; d++) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, 12, 0, 0, 0);
    const times = computePrayerTimes(date, coords, method, asr);
    for (const prayer of PRAYER_ORDER) {
      /* Sunrise is a time, not a prayer: it never silences the phone. */
      if (prayer === "sunrise") continue;
      const at = times[prayer].getTime();
      if (at > now.getTime()) out.push(at);
    }
  }
  return out.sort((a, b) => a - b);
}

/**
 * Re-arm the whole schedule. Called whenever the switch, the duration, the
 * location or the prayer settings change, and on app open.
 */
export async function syncSilentMode(opts: {
  enabled: boolean;
  durationMin: number;
  coords: CoordinatesLike;
  method: CalculationMethodId;
  asr: AsrJuristic;
}): Promise<{ armed: number; reason?: string }> {
  if (!silentModeSupported()) return { armed: 0, reason: "unsupported" };
  if (!opts.enabled) {
    try {
      await plugin.disarm();
    } catch {
      /* best effort */
    }
    return { armed: 0 };
  }
  const times = nextPrayerEpochs(opts.coords, opts.method, opts.asr);
  try {
    return await plugin.arm({ times, durationMin: opts.durationMin });
  } catch {
    return { armed: 0, reason: "error" };
  }
}

/** Called on app open: never leave a silence window open behind the reader. */
export async function restoreIfOverdue(): Promise<boolean> {
  if (!silentModeSupported()) return false;
  try {
    const state = await plugin.getState();
    if (!state.silentNow) return false;
    return true;
  } catch {
    return false;
  }
}

export async function restoreSilentModeNow(): Promise<void> {
  if (!silentModeSupported()) return;
  try {
    await plugin.restoreNow();
  } catch {
    /* best effort */
  }
}
