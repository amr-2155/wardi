/**
 * Native local notifications for prayer times (Android via Capacitor).
 *
 * Why this file exists:
 * A web page's setInterval + HTMLAudio CANNOT fire reliably when the phone
 * screen is locked or the app is backgrounded/killed — the OS suspends JS
 * timers and the browser stops audio. The only robust path on a real device
 * is the OS alarm/notification service, reached here through the Capacitor
 * LocalNotifications plugin. The in-app ticker (PrayerProvider) keeps
 * handling the foreground case; this module handles background + locked.
 *
 * Behavior:
 * - Schedules one OS notification per enabled event (adhan, pre-adhan
 *   reminder, iqama reminder, iqama notice) for the rest of today.
 * - `allowWhileIdle` lets alarms fire in Doze / with the screen locked.
 * - Tapping an adhan notification re-opens the app; the provider then plays
 *   the adhan audio (full adhan sound cannot autoplay from a killed state on
 *   modern Android — tap-to-play is the OS-blessed flow).
 * - Re-scheduling is idempotent: previous prayer notifications are cleared
 *   first, and callers guard on a signature so we don't reschedule every tick.
 */

import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { PRAYERS_ADHAN, computePrayerTimes, type PrayerId, type PrayerTimes } from "./prayer";
import type { PrayerSettings, PrePrayerSoundId } from "./prayerSettings";
import { getLocaleFromStorage, t as translate } from "./locale";
import { minutesBefore } from "./reminderTime";

export function isNativePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/* Deterministic IDs so rescheduling can cancel exactly our notifications. */
const ID_ADHAN = 1000;
const ID_PRE = 2000;
const ID_IQAMA_REMINDER = 3000;
const ID_IQAMA = 4000;
const ID_MAX = 4999;

export type NativePrayerEventKind = "adhan" | "pre" | "iqamaReminder" | "iqama";

/* Sound-carrying notification channels (Android 8+). The OS plays the adhan
   audio directly from these — no CDN, works with the screen locked/off.

   The channels are also created natively in PrayerChannels.java with alarm
   audio attributes (USAGE_ALARM), because the plugin can only ask for a sound,
   not for the stream it plays on — and the notification stream is what made
   the adhan too quiet on Amr's phone.

   v2 IDs: a channel's sound is immutable once created (Android 8+). The
   original wardi_adhan / wardi_iqama channels pointed at res/raw/adhan,
   which did not exist, so they stayed silent forever. The v2 channels pair
   with the now-bundled res/raw/adhan.mp3; the legacy IDs are deleted below
   so the system settings screen doesn't list dead channels. */
const CH_ADHAN = "wardi_adhan_v3";
const CH_IQAMA = "wardi_iqama_v3";
const CH_ALERT = "wardi_alert_v1";
/* One channel per prayer for the pre-prayer reminder (Amr, 29 Dec 2026): each
   prayer now has its own recording of "the prayer is near", and Android fixes
   a channel's sound at creation, so the five cannot share one channel. */
const CH_ALERT_FAJR = "wardi_alert_fajr_v1";
const CH_ALERT_DHUHR = "wardi_alert_dhuhr_v1";
const CH_ALERT_ASR = "wardi_alert_asr_v1";
const CH_ALERT_MAGHRIB = "wardi_alert_maghrib_v1";
const CH_ALERT_ISHA = "wardi_alert_isha_v1";

const CH_ALERT_CHIME = "wardi_alert_chime_v1";
const CH_ALERT_ADHAN = "wardi_alert_adhan_v1";

/**
 * The channel and sound resource for a prayer's pre-adhan reminder.
 *
 * The sound is the reader's pick: the five per-prayer voice clips, one calm
 * chime, or the full adhan. Each lives on its own channel because Android
 * fixes a channel's sound at creation, and all three are on the alarm stream.
 */
export function preAdhanChannel(
  prayer: PrayerId,
  soundId: PrePrayerSoundId = "voice"
): { channelId: string; sound: string } {
  if (soundId === "chime") return { channelId: CH_ALERT_CHIME, sound: "alert_chime" };
  if (soundId === "adhan") return { channelId: CH_ALERT_ADHAN, sound: "adhan" };
  switch (prayer) {
    case "fajr":
      return { channelId: CH_ALERT_FAJR, sound: "alert_fajr" };
    case "dhuhr":
      return { channelId: CH_ALERT_DHUHR, sound: "alert_dhuhr" };
    case "asr":
      return { channelId: CH_ALERT_ASR, sound: "alert_asr" };
    case "maghrib":
      return { channelId: CH_ALERT_MAGHRIB, sound: "alert_maghrib" };
    case "isha":
      return { channelId: CH_ALERT_ISHA, sound: "alert_isha" };
    default:
      /* Sunrise has no pre-adhan reminder; the old channel is a safe fallback. */
      return { channelId: CH_ALERT, sound: "alert" };
  }
}
/* Second adhan channel: the Cairo (Maadi) recording Amr asked for as an option.
   A channel's sound is fixed, so each selectable adhan sound needs its own. */
const CH_ADHAN_MAADI = "wardi_adhan_maadi_v1";
/* v3 carries the openly licensed (CC0) recording; v2 played the old clip
   whose reuse terms were never confirmed. v1 of the alert channel is new:
   the pre-adhan reminder now speaks with the muezzin clip instead of the
   phone's default notification tone. */
const LEGACY_CHANNELS = ["wardi_adhan", "wardi_iqama", "wardi_adhan_v2", "wardi_iqama_v2"];

/** Create the prayer sound channels once. Idempotent. */
export async function ensurePrayerNotificationChannels(): Promise<void> {
  if (!isNativePlatform()) return;
  for (const id of LEGACY_CHANNELS) {
    try {
      await LocalNotifications.deleteChannel({ id });
    } catch {
      /* channel never existed on this device — fine */
    }
  }
  try {
    await LocalNotifications.createChannel({
      id: CH_ADHAN,
      name: "الأذان",
      description: "صوت الأذان في موعده",
      importance: 4, // HIGH
      sound: "adhan",
      vibration: true,
      visibility: 1, // PUBLIC
    });
    await LocalNotifications.createChannel({
      id: CH_IQAMA,
      name: "الإقامة",
      description: "صوت الإقامة في موعدها",
      importance: 4,
      sound: "adhan",
      vibration: true,
      visibility: 1,
    });
    await LocalNotifications.createChannel({
      id: CH_ADHAN_MAADI,
      name: "الأذان — المعادي",
      description: "أذان المعادي، القاهرة",
      importance: 4,
      sound: "adhan_maadi",
      vibration: true,
      visibility: 1,
    });
    await LocalNotifications.createChannel({
      id: CH_ALERT,
      name: "تنبيه الصلاة",
      description: "تنبيه قبل الأذان بصوت مؤذن",
      importance: 4,
      sound: "alert",
      vibration: true,
      visibility: 1,
    });
    for (const [id, name, prayer] of [
      [CH_ALERT_FAJR, "تنبيه قبل الفجر", "fajr"],
      [CH_ALERT_DHUHR, "تنبيه قبل الظهر", "dhuhr"],
      [CH_ALERT_ASR, "تنبيه قبل العصر", "asr"],
      [CH_ALERT_MAGHRIB, "تنبيه قبل المغرب", "maghrib"],
      [CH_ALERT_ISHA, "تنبيه قبل العشاء", "isha"],
    ] as const) {
      await LocalNotifications.createChannel({
        id,
        name,
        description: "تنبيه قبل الأذان بصوت مؤذن",
        importance: 4,
        sound: `alert_${prayer}`,
        vibration: true,
        visibility: 1,
      });
    }
  } catch {
    /* best-effort — channel creation failures are non-fatal */
  }
}

export interface ScheduledPrayerSignature {
  signature: string;
}

export function prayerScheduleSignature(
  dateKey: string,
  times: PrayerTimes,
  settings: PrayerSettings,
  coords: { latitude: number; longitude: number }
): string {
  const parts = [
    dateKey,
    settings.enabled ? 1 : 0,
    settings.adhanEnabled ? 1 : 0,
    settings.preAdhanReminderEnabled ? 1 : 0,
    settings.preAdhanLeadMin,
    PRAYERS_ADHAN.map((p) => (settings.prePrayerPerPrayer[p] ? 1 : 0)).join(""),
    settings.iqamaOffsetMin,
    settings.iqamaReminderEnabled ? 1 : 0,
    settings.iqamaReminderLeadMin,
    settings.method,
    settings.asr,
    coords.latitude.toFixed(3),
    coords.longitude.toFixed(3),
    ...PRAYERS_ADHAN.map((p) => times[p].getTime()),
  ];
  return parts.join("|");
}

function label(key: string, params?: Record<string, string | number>): string {
  try {
    return translate(getLocaleFromStorage(), key, params);
  } catch {
    return key;
  }
}

function prayerName(p: PrayerId): string {
  const map: Record<PrayerId, string> = {
    fajr: "prayer.fajr",
    sunrise: "prayer.sunrise",
    dhuhr: "prayer.dhuhr",
    asr: "prayer.asr",
    maghrib: "prayer.maghrib",
    isha: "prayer.isha",
  };
  return label(map[p]);
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (!isNativePlatform()) return false;
  try {
    const cur = await LocalNotifications.checkPermissions();
    if (cur.display === "granted") return true;
    const req = await LocalNotifications.requestPermissions();
    return req.display === "granted";
  } catch {
    return false;
  }
}

async function clearPrayerNotifications(): Promise<void> {
  try {
    const pending = await LocalNotifications.getPending();
    const ours = (pending.notifications ?? []).filter(
      (n: { id?: number }) =>
        typeof n.id === "number" && n.id >= ID_ADHAN && n.id <= ID_MAX
    );
    if (ours.length > 0) {
      await LocalNotifications.cancel({
        notifications: ours.map((n: { id: number }) => ({ id: n.id })),
      });
    }
  } catch {
    /* best-effort */
  }
}

export interface NativeScheduleInput {
  times: PrayerTimes;
  /** Coordinates for the days after today; without them only today is armed. */
  coords?: { latitude: number; longitude: number };
  /** How many days to arm, today included. */
  days?: number;
  settings: PrayerSettings;
  formatTime: (d: Date) => string;
}

/**
 * (Re)schedule today's remaining prayer notifications natively.
 * Past events are skipped — the foreground ticker already handles those.
 */
export async function schedulePrayerNotifications(
  input: NativeScheduleInput
): Promise<Set<string>> {
  if (!isNativePlatform()) return new Set<string>();
  const { times, settings, formatTime } = input;
  await clearPrayerNotifications();
  if (!settings.enabled) return new Set<string>();
  await ensurePrayerNotificationChannels();

  const now = Date.now();
  const toSchedule: Array<{
    id: number;
    title: string;
    body: string;
    at: Date;
    extra: { kind: NativePrayerEventKind; prayer: PrayerId };
  }> = [];

  /* Arm the days ahead, not just the hours left in this one.
   *
   * Scheduling only "today's remaining" meant that a phone left closed
   * overnight had no alarm for Fajr at all -- nothing was late, nothing was
   * dropped, it was simply never armed. Seven days is the horizon: long enough
   * that a reader who opens the app once a week never loses an adhan, short
   * enough that a moved city or a changed method re-arms quickly. */
  const horizon = Math.max(1, Math.min(7, input.days ?? 7));
  const dayList: PrayerTimes[] = [times];
  if (input.coords) {
    for (let d = 1; d < horizon; d += 1) {
      const day = new Date();
      day.setDate(day.getDate() + d);
      dayList.push(computePrayerTimes(day, input.coords, settings.method, settings.asr));
    }
  }

  dayList.forEach((dayTimes, dayIndex) => {
  /* Ten ids per day keeps each day inside its own band: the four bases are
     1000 apart and a week needs 70 slots. */
  const off = dayIndex * 10;
  PRAYERS_ADHAN.forEach((p, i) => {
    const t = dayTimes[p].getTime();
    const name = prayerName(p);

    if (settings.adhanEnabled && t > now) {
      toSchedule.push({
        id: ID_ADHAN + off + i,
        title: label("adhan.title", { prayer: name }),
        body: label("adhan.playingBody", { prayer: name, time: formatTime(dayTimes[p]) }),
        at: new Date(t),
        extra: { kind: "adhan", prayer: p },
      });
    }
    if (settings.preAdhanReminderEnabled && settings.prePrayerPerPrayer[p]) {
      const at = minutesBefore(dayTimes[p], settings.preAdhanLeadMin).getTime();
      if (at > now) {
        // `reminder.*` is the daily WARD reminder ({{n}}/{{from}}/{{to}}).
        // The pre-adhan reminder has its own {{prayer}} keys; using the ward
        // body here shipped a notification with literal {{n}}/{{from}}/{{to}}.
        toSchedule.push({
          id: ID_PRE + off + i,
          title: label("prayer.reminderTitle"),
          body: label("prayer.reminderBody", { prayer: name }),
          at: new Date(at),
          extra: { kind: "pre", prayer: p },
        });
      }
    }
    if (settings.iqamaOffsetMin > 0) {
      const iqama = t + settings.iqamaOffsetMin * 60000;
      if (settings.iqamaReminderEnabled) {
        const at = iqama - settings.iqamaReminderLeadMin * 60000;
        if (at > now) {
          toSchedule.push({
            id: ID_IQAMA_REMINDER + off + i,
            title: label("iqama.reminderTitle"),
            body: label("iqama.soonBody", { prayer: name }),
            at: new Date(at),
            extra: { kind: "iqamaReminder", prayer: p },
          });
        }
      }
      if (settings.adhanEnabled && iqama > now) {
        toSchedule.push({
          id: ID_IQAMA + off + i,
          title: label("iqama.title"),
          body: label("iqama.body", { prayer: name }),
          at: new Date(iqama),
          extra: { kind: "iqama", prayer: p },
        });
      }
    }
  });
  });

  if (toSchedule.length === 0) return new Set<string>();
  try {
    await LocalNotifications.schedule({
      notifications: toSchedule.map((n) => {
        /* The notification sound must match the adhan voice the user picked,
           so the Maadi recording gets its own channel. */
        const adhanChannel =
          settings.adhanSoundId === "sheikh-maadi"
            ? { channelId: CH_ADHAN_MAADI, sound: "adhan_maadi" }
            : { channelId: CH_ADHAN, sound: "adhan" };
        const soundChannel =
          n.extra.kind === "adhan"
            ? adhanChannel
            : n.extra.kind === "iqama"
              ? { channelId: CH_IQAMA, sound: "adhan" }
              : n.extra.kind === "pre"
                ? preAdhanChannel(n.extra.prayer, settings.prePrayerSoundId)
                : {};
        return {
          id: n.id,
          title: n.title,
          body: n.body,
          schedule: { at: n.at, allowWhileIdle: true },
          ...soundChannel,
          smallIcon: "ic_stat_wardi",
          extra: n.extra,
        };
      }),
    });
    return new Set(toSchedule.map((n) => `${n.extra.kind}:${n.extra.prayer}`));
  } catch {
    /* scheduling unsupported — foreground ticker still covers open app */
    return new Set<string>();
  }
}

export async function cancelAllPrayerNotifications(): Promise<void> {
  if (!isNativePlatform()) return;
  await clearPrayerNotifications();
}

let tapListenerReady = false;

/**
 * When the user taps an adhan notification, the OS re-opens the app.
 * `onAdhanTap` lets the provider play the adhan audio at that moment.
 * Registered once per app lifetime.
 */
export async function onAdhanNotificationTap(
  onAdhanTap: (prayer: PrayerId) => void
): Promise<void> {
  if (!isNativePlatform() || tapListenerReady) return;
  tapListenerReady = true;
  try {
    await LocalNotifications.addListener(
      "localNotificationActionPerformed",
      (action: { notification?: { extra?: unknown } }) => {
        try {
          const extra = action.notification?.extra as
            | { kind?: unknown; prayer?: unknown }
            | undefined;
          if (extra?.kind === "adhan" && typeof extra.prayer === "string") {
            onAdhanTap(extra.prayer as PrayerId);
          }
        } catch {
          /* ignore malformed payloads */
        }
      }
    );
  } catch {
    /* listeners unsupported */
  }
}
