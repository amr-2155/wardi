/**
 * Today's ward, pushed to the Android home-screen widget.
 *
 * The web app owns the numbers (it already knows the pages, what was read and
 * what is left); the widget only draws them. The payload is small and purely
 * presentational so the native side never has to re-derive a ward rule.
 *
 * Everything here is a no-op outside the native shell, and a failure to reach
 * the widget is swallowed: the app must keep working even when the widget
 * cannot draw.
 */

import { Capacitor, registerPlugin } from "@capacitor/core";

interface WardiWardWidgetPlugin {
  syncWardWidget(options: { payload: string }): Promise<void>;
}

const plugin: WardiWardWidgetPlugin | null = Capacitor.isNativePlatform()
  ? registerPlugin<WardiWardWidgetPlugin>("WardiWidget")
  : null;

export interface WardWidgetState {
  /** "وردي — ورد النهاردة" or the khatma name. */
  title: string;
  /** "صفحة ١ ← ٢٥" */
  range: string;
  /** Pages confirmed in today's ward. */
  done: number;
  /** Pages in today's ward. */
  total: number;
  /** 0–100, for the thin bar. */
  percent: number;
  complete: boolean;
  /** Shown instead of "done / total" once the ward is finished. */
  doneLabel: string;
}

export async function syncWardWidget(state: WardWidgetState): Promise<void> {
  if (!plugin) return;
  try {
    await plugin.syncWardWidget({ payload: JSON.stringify(state) });
  } catch {
    /* The widget is a convenience; the app is the product. */
  }
}
