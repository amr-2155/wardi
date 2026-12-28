/**
 * Automatic backups.
 *
 * The manual export in Settings asks the reader to remember something, and
 * nobody does: the whole point of a backup is that it exists before the day it
 * is needed. So the app takes one itself -- once a week on its own, and once
 * right before any operation that overwrites or deletes data (a restore, a
 * reset, a new khatma).
 *
 * Where it lands: the app's own Documents folder, as plain JSON in the same
 * format the manual export writes, so the existing import path can read it
 * without a second format to maintain. Only the last few are kept.
 *
 * What it does NOT do: it never asks for a permission, never opens a chooser
 * and never blocks the screen. A failed backup is silent -- the next launch
 * tries again -- and the notification is skipped unless the app already has
 * notification permission for its reminders.
 */

import { Capacitor } from "@capacitor/core";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { LocalNotifications } from "@capacitor/local-notifications";
import { createBackup, type WardAppSnapshot } from "./backup";
import { getLocaleFromStorage, t as translate } from "./locale";

/** Where the automatic copies live, inside the app's Documents folder. */
const DIR = "wardi-backups";
/** One a week is enough to cover a lost phone without filling the folder. */
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** How many automatic copies are kept. */
const KEEP = 6;
/** Stable notification id, so a new backup replaces the previous notice. */
const NOTE_ID = 4200;
/** localStorage record of when the last one ran and which files exist. */
const META_KEY = "ward:v2:backup:auto";

export type AutoBackupMeta = { lastAt: number | null; files: string[] };

function readMeta(): AutoBackupMeta {
  try {
    const raw = window.localStorage.getItem(META_KEY);
    if (!raw) return { lastAt: null, files: [] };
    const parsed = JSON.parse(raw) as Partial<AutoBackupMeta>;
    return {
      lastAt: typeof parsed.lastAt === "number" ? parsed.lastAt : null,
      files: Array.isArray(parsed.files) ? parsed.files.filter((f) => typeof f === "string") : [],
    };
  } catch {
    return { lastAt: null, files: [] };
  }
}

function writeMeta(meta: AutoBackupMeta): void {
  try {
    window.localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {
    // a full quota must not break the backup that already succeeded
  }
}

/** When the last automatic backup ran, or null. */
export function lastAutoBackupAt(): number | null {
  return readMeta().lastAt;
}

/** Automatic backups only exist on the device; a browser has no such folder. */
export function autoBackupSupported(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  } catch {
    return false;
  }
}

export type AutoBackupOutcome = {
  ran: boolean;
  reason?: "not-native" | "recent" | "failed";
  path?: string;
};

/** yyyy-mm-dd-hhmm, sortable so pruning never needs to read the files. */
function stamp(now: number): string {
  const d = new Date(now);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(
    d.getMinutes()
  )}`;
}

/** Delete the oldest automatic copies beyond KEEP. Never throws. */
async function prune(): Promise<string[]> {
  try {
    const listing = await Filesystem.readdir({ path: DIR, directory: Directory.Documents });
    const names = listing.files
      .map((f) => f.name)
      .filter((name) => name.startsWith("wardi-auto-") && name.endsWith(".json"))
      .sort();
    const extra = names.slice(0, Math.max(0, names.length - KEEP));
    for (const name of extra) {
      await Filesystem.deleteFile({ path: `${DIR}/${name}`, directory: Directory.Documents });
    }
    return names.filter((name) => !extra.includes(name));
  } catch {
    return [];
  }
}

/** Tell the reader a copy exists, when the app may already post notifications. */
async function notifyDone(): Promise<void> {
  try {
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== "granted") return;
    const locale = getLocaleFromStorage();
    await LocalNotifications.schedule({
      notifications: [
        {
          id: NOTE_ID,
          title: translate(locale, "backup.doneTitle"),
          body: translate(locale, "backup.doneBody"),
          schedule: { at: new Date(Date.now() + 2000) },
        },
      ],
    });
  } catch {
    // the backup itself already succeeded; a missing notice is not a failure
  }
}

/**
 * Write one automatic backup, unless the last one is still fresh.
 *
 * `force` is for the moments where waiting a week would be exactly wrong: a
 * restore, a reset, a new khatma.
 */
export async function runAutoBackup(
  ward: WardAppSnapshot,
  opts: { force?: boolean } = {}
): Promise<AutoBackupOutcome> {
  if (!autoBackupSupported()) return { ran: false, reason: "not-native" };
  const meta = readMeta();
  const now = Date.now();
  if (!opts.force && meta.lastAt && now - meta.lastAt < WEEK_MS) {
    return { ran: false, reason: "recent" };
  }
  const name = `wardi-auto-${stamp(now)}.json`;
  try {
    /* The snapshot is serialized before the first await, so a forced backup
       taken on the way into a reset still holds the data being replaced. */
    const data = createBackup(ward);
    await Filesystem.writeFile({
      path: `${DIR}/${name}`,
      data,
      directory: Directory.Documents,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    const files = await prune();
    writeMeta({ lastAt: now, files: files.length ? files : [name] });
    await notifyDone();
    return { ran: true, path: `${DIR}/${name}` };
  } catch {
    return { ran: false, reason: "failed" };
  }
}
