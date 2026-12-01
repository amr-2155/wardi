/**
 * Open an external link outside the app.
 *
 * Inside the Android shell a plain `window.open` keeps the URL in the WebView
 * (or does nothing), so a YouTube link would look broken. The native bridge
 * hands it to the system with ACTION_VIEW, which opens the YouTube app or the
 * browser. Everywhere else the normal `window.open` is used.
 */

import { Capacitor, registerPlugin } from "@capacitor/core";

type NavigationBridge = {
  openUrl: (options: { url: string }) => Promise<{ opened?: boolean }>;
};

const WardiNavigation = registerPlugin<NavigationBridge>("WardiNavigation");

/** True only for an absolute http(s) URL; anything else is refused. */
export function isSafeExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/** Returns true when the link was actually handed off. */
export async function openExternal(url: string): Promise<boolean> {
  if (!isSafeExternalUrl(url)) return false;
  try {
    if (Capacitor.isNativePlatform()) {
      const result = await WardiNavigation.openUrl({ url });
      if (result?.opened) return true;
    }
  } catch {
    /* fall through to the browser path */
  }
  try {
    window.open(url, "_blank", "noopener,noreferrer");
    return true;
  } catch {
    return false;
  }
}
