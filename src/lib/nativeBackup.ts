/**
 * Saving a backup file where the user can find it.
 *
 * In a browser the export is a blob plus a download link. Inside the Android
 * app that link has no download handler, so it produced nothing: the user
 * pressed "تصدير" and no file appeared. On a device we therefore hand the same
 * JSON to the native WardiBackup plugin, which writes it into the phone's
 * Downloads folder and tells us the path to show. Everywhere else, and if the
 * plugin is missing or fails, the caller keeps the browser download.
 */

import { Capacitor, registerPlugin } from "@capacitor/core";

type BackupBridge = {
  save: (options: { name: string; data: string }) => Promise<{ path?: string }>;
  share: (options: { name: string; data: string }) => Promise<{ shared?: boolean }>;
};

const WardiBackup = registerPlugin<BackupBridge>("WardiBackup");

/** True when the app is running inside the Android shell rather than a browser. */
export function canSaveBackupNatively(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  } catch {
    return false;
  }
}

/**
 * Writes the backup into the phone's Downloads folder.
 * Returns the human-readable location, or null when the native save was not
 * possible (the caller then falls back to the browser download).
 */
export async function saveBackupNatively(name: string, data: string): Promise<string | null> {
  if (!canSaveBackupNatively()) return null;
  try {
    const result = await WardiBackup.save({ name, data });
    return result?.path ?? null;
  } catch {
    return null;
  }
}

/**
 * Hands the same backup JSON to Android's share sheet, so it can leave the
 * phone through Drive, WhatsApp, mail or anything else he has installed.
 * Returns true when the chooser actually opened.
 *
 * The plugin writes a copy into the app's cache and shares that file through
 * the FileProvider; nothing here needs storage permission.
 */
export async function shareBackupNatively(name: string, data: string): Promise<boolean> {
  if (!canSaveBackupNatively()) return false;
  try {
    const result = await WardiBackup.share({ name, data });
    return result?.shared === true;
  } catch {
    return false;
  }
}
