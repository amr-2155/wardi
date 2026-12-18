import { LocalNotifications } from "@capacitor/local-notifications";
import { getLocaleFromStorage, t as translate, type Locale } from "./locale";
import { nextReminderAt } from "./reminderTime";
import { ensureReminderPermission, isNativePlatform, type ReminderResult } from "./wardReminder";

/**
 * The second reminder: «ورد اليوم فات» — it exists only while the ward is open.
 *
 * Kept out of wardReminder.ts on purpose (that module is frozen), but it
 * follows the same rules: its own notification id and channel, an inexact
 * windowed alarm (no exact-alarm permission, so it can never bounce the
 * reader into Android settings), and it is re-evaluated whenever the ward
 * state changes — finishing the ward cancels today's nudge instead of firing
 * at someone who already read.
 */
const ID_WARD_LATE = 5002;
const CH_WARD_LATE = "wardi_ward_late";

export type LateWardReminderInput = {
  /** The user turned the "ward is still open" nudge on. */
  enabled: boolean;
  /** Local "HH:MM" the nudge should arrive at. */
  time: string;
  pages: number;
  fromPage: number;
  toPage: number;
  /** When the ward is already finished there is nothing to remind about. */
  doneToday: boolean;
  locale?: Locale;
  now?: Date;
};

export async function scheduleLateWardReminder(
  input: LateWardReminderInput
): Promise<ReminderResult> {
  const locale = input.locale ?? getLocaleFromStorage();
  const now = input.now ?? new Date();

  // Drop the previous alarm first, so an edit or a completion cannot leave an
  // orphaned notification behind.
  try {
    await LocalNotifications.cancel({ notifications: [{ id: ID_WARD_LATE }] });
  } catch {
    /* nothing was scheduled */
  }

  if (!input.enabled || input.doneToday) {
    return { status: "cancelled", native: isNativePlatform() };
  }

  const at = nextReminderAt(input.time, now);
  if (!at) return { status: "error", native: false };
  if (!isNativePlatform()) return { status: "unsupported", native: false };

  const granted = await ensureReminderPermission();
  if (!granted) return { status: "permission-denied", native: false };

  try {
    await LocalNotifications.createChannel({
      id: CH_WARD_LATE,
      name: translate(locale, "reminder.channelName"),
      description: translate(locale, "reminder.channelDescription"),
      importance: 3, // DEFAULT: a nudge, not an alarm
    });
    await LocalNotifications.schedule({
      notifications: [
        {
          id: ID_WARD_LATE,
          title: translate(locale, "wardLate.title"),
          body: translate(locale, "wardLate.body", {
            n: input.pages,
            from: input.fromPage,
            to: input.toPage,
          }),
          schedule: { at, allowWhileIdle: true },
          // MUST stay false, same reason as the daily reminder.
          isExactNotification: false,
          channelId: CH_WARD_LATE,
          extra: { kind: "wardLateReminder" },
          smallIcon: "ic_stat_wardi",
        },
      ],
    });
    return { status: "scheduled", at, native: true };
  } catch {
    return { status: "error", native: false };
  }
}
