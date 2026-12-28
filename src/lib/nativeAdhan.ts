/**
 * The adhan, played natively on the alarm stream.
 *
 * The WebView's <audio> mixes on the MUSIC stream at the media volume, so an
 * adhan started from inside the app was quiet even with the phone's volume
 * turned up -- the reader was raising the alarm volume, which the media stream
 * ignores. On the phone the adhan now goes through a small native player with
 * USAGE_ALARM, the same attributes the notification channels already use, so
 * both paths follow the same volume and sound the same.
 *
 * Returns false when there is no native player (browser, or an older build), so
 * the caller keeps its <audio> path.
 */

import { Capacitor, registerPlugin } from "@capacitor/core";

type AdhanBridge = {
  play: (options: { file: string }) => Promise<{ playing?: boolean }>;
  stop: () => Promise<void>;
};

const AdhanPlayer = registerPlugin<AdhanBridge>("AdhanPlayer");

export function nativeAdhanAvailable(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  } catch {
    return false;
  }
}

/** Start the adhan. Resolves false when the native player did not take it. */
export async function playAdhanNatively(file: string): Promise<boolean> {
  if (!nativeAdhanAvailable()) return false;
  try {
    const result = await AdhanPlayer.play({ file });
    return result?.playing === true;
  } catch {
    return false;
  }
}

export async function stopAdhanNatively(): Promise<void> {
  if (!nativeAdhanAvailable()) return;
  try {
    await AdhanPlayer.stop();
  } catch {
    // nothing playing
  }
}
