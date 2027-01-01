/**
 * OS-scheduled «اللهم صل على محمد وعلى آل محمد» reminders.
 *
 * The reader asked for a voice reminder at a chosen interval. The wording in
 * the notification is the full form with its source; the sound is a short
 * recording of «صلِّ على محمد» (see `res/raw/salawat.mp3`, licence recorded in
 * Settings next to the adhan voices).
 *
 * Honesty rules match the white-days reminders:
 * - a browser build returns `unsupported`, never a fake success;
 * - permission is checked, then requested, and a refusal is reported;
 * - alarms stay inexact (`allowWhileIdle`, no exact-alarm request) so the app
 *   never bounces the reader into Android's "Alarms & reminders" screen;
 * - every run cancels our own IDs first, so changing the interval cannot leave
 *   a stale or duplicated reminder behind.
 *
 * The OS owns delivery, so this works with the app closed. A day of reminders
 * is queued each time the app opens; that is the whole lifetime of a queue on
 * Android, and re-arming on open keeps it full without a background service.
 *
 * DEVICE-DEPENDENT: delivery and loudness are only provable on real hardware.
 */

import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";

/** Channel created natively on the ALARM stream — the same lesson the adhan
    taught: a channel's stream is fixed at creation, and USAGE_NOTIFICATION
    follows the notification volume, which came out too quiet. */
const CH_SALAWAT = "wardi_salawat_v1";
/** Raw resource name, without the extension. */
const SOUND = "salawat";
const ID_BASE = 7500;
const MAX_QUEUE = 48;
/** Below this the reminder would be noise rather than a reminder. */
const MIN_INTERVAL = 15;

export const SALAWAT_TITLE = "الصلاة على النبي ﷺ";
export const SALAWAT_BODY = "اللهم صل على محمد وعلى آل محمد — رواه البخاري (3370)";

export type SalawatStatus =
  | "scheduled"
  | "cancelled"
  | "permission-denied"
  | "unsupported"
  | "error";

export type SalawatResult = {
  status: SalawatStatus;
  /** How many reminders the OS accepted. */
  count: number;
  /** True only when a native call actually returned. */
  native: boolean;
};

function isNative(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

function queueSize(minutes: number): number {
  return Math.max(1, Math.min(MAX_QUEUE, Math.ceil((24 * 60) / minutes)));
}

function ids(count: number): { id: number }[] {
  return Array.from({ length: count }, (_, i) => ({ id: ID_BASE + i }));
}

export async function scheduleSalawatReminders(input: {
  enabled: boolean;
  intervalMinutes: number;
  now?: Date;
}): Promise<SalawatResult> {
  if (!isNative()) return { status: "unsupported", count: 0, native: false };

  const minutes = Math.max(0, Math.floor(input.intervalMinutes));
  const count = minutes >= MIN_INTERVAL ? queueSize(minutes) : 0;

  /* Clear both the queue this interval needs and the longest one a previous
     setting could have left behind. */
  try {
    await LocalNotifications.cancel({ notifications: ids(MAX_QUEUE) });
  } catch {
    /* ids that were never scheduled are fine to miss */
  }

  if (!input.enabled || count === 0) {
    return { status: "cancelled", count: 0, native: true };
  }

  try {
    let perm = await LocalNotifications.checkPermissions();
    if (perm.display !== "granted") {
      perm = await LocalNotifications.requestPermissions();
    }
    if (perm.display !== "granted") {
      return { status: "permission-denied", count: 0, native: true };
    }

    const start = (input.now ?? new Date()).getTime();
    await LocalNotifications.schedule({
      notifications: Array.from({ length: count }, (_, i) => ({
        id: ID_BASE + i,
        title: SALAWAT_TITLE,
        body: SALAWAT_BODY,
        schedule: { at: new Date(start + (i + 1) * minutes * 60_000), allowWhileIdle: true },
        channelId: CH_SALAWAT,
        sound: SOUND,
        smallIcon: "ic_stat_wardi",
      })),
    });
    return { status: "scheduled", count, native: true };
  } catch {
    return { status: "error", count: 0, native: true };
  }
}

/**
 * One reminder a few seconds from now, so the reader can hear the recording
 * before committing to a whole day of them.
 */
export async function testSalawatReminder(seconds = 5): Promise<SalawatResult> {
  if (!isNative()) return { status: "unsupported", count: 0, native: false };
  try {
    let perm = await LocalNotifications.checkPermissions();
    if (perm.display !== "granted") {
      perm = await LocalNotifications.requestPermissions();
    }
    if (perm.display !== "granted") {
      return { status: "permission-denied", count: 0, native: true };
    }
    await LocalNotifications.schedule({
      notifications: [
        {
          id: ID_BASE + MAX_QUEUE,
          title: SALAWAT_TITLE,
          body: SALAWAT_BODY,
          schedule: { at: new Date(Date.now() + seconds * 1000), allowWhileIdle: true },
          channelId: CH_SALAWAT,
          sound: SOUND,
          smallIcon: "ic_stat_wardi",
        },
      ],
    });
    return { status: "scheduled", count: 1, native: true };
  } catch {
    return { status: "error", count: 0, native: true };
  }
}
