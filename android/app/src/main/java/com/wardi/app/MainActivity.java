package com.wardi.app;

import android.content.Intent;
import android.os.Bundle;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    // Prayer sound channels on the alarm stream, created before any JS runs so
    // a channel's immutable sound/stream settings are the ones we want.
    PrayerChannels.ensure(this);
    // Native TTS for the adhkar screen, the widget bridge and the widget
    // deep-link channel. Android System WebView has no Web Speech API, so the
    // TTS bridge is what makes automatic recitation work inside the app.
    registerPlugin(DhikrVoicePlugin.class);
    registerPlugin(WardiNavigationPlugin.class);
    registerPlugin(WardiWidgetPlugin.class);
    // Backup files must land somewhere the user can find them: the WebView has
    // no download handler, so the export goes through this plugin instead.
    registerPlugin(WardiBackupPlugin.class);
    registerPlugin(TafsirAudioPlugin.class);
    // The in-app adhan on the alarm stream, so it is as loud as the
    // notification the OS posts for the same prayer.
    registerPlugin(AdhanPlayerPlugin.class);
    // Auto-silent at prayer time: the OS-side half (DND access, ringer
    // save/restore, alarm bookkeeping). The web app owns the times.
    registerPlugin(SilentModePlugin.class);
    super.onCreate(savedInstanceState);
    // Draw the WebView edge-to-edge. The mushaf reader hides the system bars,
    // and the strip the status bar used to occupy stayed behind as a dark
    // band over the page while the WebView was boxed below it. Now the paper
    // reaches the top of the screen, and screens keep their content clear of
    // the bars through env(safe-area-inset-*) (viewport-fit: cover).
    WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
    // The mushaf reader hides the system bars from JS through Capacitor's
    // built-in SystemBars plugin. This behaviour lets an edge swipe reveal
    // them for a moment instead of leaving them pinned over the page.
    WindowInsetsControllerCompat controller =
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
    controller.setSystemBarsBehavior(
        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    handleWidgetIntent(getIntent());
    // The start-up animation, over the WebView while it loads. Only a cold
    // start shows it; a warm resume goes straight to the app.
    SplashVideoOverlay.showOnce(this, savedInstanceState == null);
  }

  @Override
  protected void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    // Keep the activity's intent in sync so a widget tap while the app is
    // already open still reaches JS through the `launchRequest` event.
    setIntent(intent);
    handleWidgetIntent(intent);
  }

  /**
   * A home-screen widget fires an Intent with `wardi_open = "prayer"`. The
   * value is kept in {@link WardiLaunch} for the cold-start read and pushed to
   * the live JS listener for the warm-start case.
   */
  private void handleWidgetIntent(Intent intent) {
    if (intent == null) return;
    String screen = intent.getStringExtra("wardi_open");
    if (screen == null || screen.isEmpty()) return;
    // Consume it: a configuration change must not navigate again later.
    intent.removeExtra("wardi_open");
    WardiLaunch.current = screen;
    WardiNavigationPlugin.notifyLaunch(screen);
  }
}
