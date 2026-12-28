/**
 * A daily nudge for the morning and evening adhkar.
 *
 * The app already reminds the reader about the ward and the prayers; the adhkar
 * had nothing, which is backwards -- they are the shortest part of the day's
 * worship and the easiest to lose track of. Two repeating OS notifications, one
 * for each half of the day, is all this needs.
 *
 * Times are fixed at 07:00 and 17:30 rather than tied to prayer times: the
 * adhkar window is wide, and a reminder that moves every day is one the reader
 * stops trusting. The switch is stored on its own key, so turning it off is
 * independent of the prayer notifications.
 */

import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { getLocaleFromStorage, t as translate } from "./locale";

const KEY = "ward:v2:adhkar-reminders";

/* Deterministic ids so rescheduling cancels exactly these two. */
const ID_MORNING = 4311;
const ID_EVENING = 4312;

const MORNING = { hour: 7, minute: 0 };
const EVENING = { hour: 17, minute: 30 };

export type AdhkarReminderState = { enabled: boolean };

export function loadAdhkarReminders(): AdhkarReminderState {
  if (typeof window === "undefined") return { enabled: false };
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return { enabled: false };
    const parsed = JSON.parse(raw) as Partial<AdhkarReminderState>;
    return { enabled: parsed?.enabled === true };
  } catch {
    return { enabled: false };
  }
}

export function adhkarRemindersSupported(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * Apply the switch: schedule both notices, or cancel them.
 *
 * Returns the state the OS actually accepted, so the screen never shows a
 * switch as on when the permission was refused.
 */
export async function applyAdhkarReminders(enabled: boolean): Promise<boolean> {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(KEY, JSON.stringify({ enabled }));
    } catch {
      // storage best-effort
    }
  }
  if (!adhkarRemindersSupported()) return enabled;
  try {
    await LocalNotifications.cancel({
      notifications: [{ id: ID_MORNING }, { id: ID_EVENING }],
    });
    if (!enabled) return false;

    const perm = await LocalNotifications.checkPermissions();
    let display = perm.display;
    if (display !== "granted") {
      const asked = await LocalNotifications.requestPermissions();
      display = asked.display;
    }
    if (display !== "granted") {
      /* The reader said no to notifications: keep the switch off rather than
         promise a reminder that cannot arrive. */
      if (typeof window !== "undefined") {
        window.localStorage.setItem(KEY, JSON.stringify({ enabled: false }));
      }
      return false;
    }

    const locale = getLocaleFromStorage();
    await LocalNotifications.schedule({
      notifications: [
        {
          id: ID_MORNING,
          title: translate(locale, "adhkar.reminderMorningTitle"),
          body: translate(locale, "adhkar.reminderMorningBody"),
          schedule: { on: MORNING, repeats: true, allowWhileIdle: true },
        },
        {
          id: ID_EVENING,
          title: translate(locale, "adhkar.reminderEveningTitle"),
          body: translate(locale, "adhkar.reminderEveningBody"),
          schedule: { on: EVENING, repeats: true, allowWhileIdle: true },
        },
      ],
    });
    return true;
  } catch {
    return false;
  }
}
