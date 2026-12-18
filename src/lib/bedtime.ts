/**
 * The pre-sleep nudge for an unfinished ward.
 *
 * The OS reminder fires whether or not the ward is done, because a scheduled
 * notification cannot look at progress. This is the in-app half: after the
 * late-reminder time, Home says the ward is still open, once, and stops for
 * the rest of the local day as soon as he dismisses it. The switch that turns
 * it off entirely is the existing late-reminder setting, so there is still
 * only one place to control it.
 */
const KEY = "ward:v2:bedtime-dismissed:v1";

function dayKeyOf(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function bedtimeDismissedToday(now: Date = new Date()): boolean {
  try {
    return localStorage.getItem(KEY) === dayKeyOf(now);
  } catch {
    return false;
  }
}

export function dismissBedtime(now: Date = new Date()): void {
  try {
    localStorage.setItem(KEY, dayKeyOf(now));
  } catch {
    /* storage is best-effort */
  }
}

/** True once the late-reminder time has passed and today's ward is still open. */
export function bedtimeDue(opts: {
  now?: Date;
  enabled: boolean;
  time: string;
  remaining: number;
}): boolean {
  if (!opts.enabled || opts.remaining <= 0) return false;
  const now = opts.now ?? new Date();
  const [h, m] = opts.time.split(":").map((v) => Number(v));
  if (!Number.isFinite(h) || !Number.isFinite(m)) return false;
  const due = new Date(now);
  due.setHours(h, m, 0, 0);
  if (now.getTime() < due.getTime()) return false;
  return !bedtimeDismissedToday(now);
}
