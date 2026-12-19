package com.wardi.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import java.util.ArrayList;
import java.util.List;

/**
 * The alarm bookkeeping for auto-silent.
 *
 * The web side owns the prayer times (it already computes them for the screens
 * and the widgets), so this class only takes the epochs it is handed and keeps
 * two kinds of alarm: one to silence at each prayer and one to restore at the
 * end of the window. Every alarm it schedules is written down, so disarming can
 * cancel exactly those and nothing else.
 */
public class SilentModeScheduler {

  private static final String PREFS = "wardi_silent_mode";
  private static final String KEY_ARMED = "armedEpochs";
  private static final String KEY_RESTORES = "restoreEpochs";

  private static int requestCode(long atMs, int salt) {
    /* Stable per (time, kind) so re-arming replaces instead of duplicating. */
    return (int) ((atMs / 60_000L) % 1_000_000L) * 10 + salt;
  }

  private static PendingIntent pending(Context context, long atMs, int salt, Intent intent) {
    int flags =
        PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
    return PendingIntent.getBroadcast(context, requestCode(atMs, salt), intent, flags);
  }

  private static void set(Context context, long atMs, PendingIntent pi) {
    AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
    if (am == null) return;
    boolean exact = true;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      exact = am.canScheduleExactAlarms();
    }
    try {
      if (exact) {
        am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMs, pi);
      } else {
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMs, pi);
      }
    } catch (SecurityException ignored) {
      /* Exact alarms revoked mid-flight: the inexact path is the fallback. */
      am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMs, pi);
    }
  }

  static void scheduleRestore(Context context, long atMs) {
    Intent intent = new Intent(context, SilentModeReceiver.class);
    intent.setAction(SilentModeReceiver.ACTION_RESTORE);
    set(context, atMs, pending(context, atMs, 1, intent));
    remember(context, KEY_RESTORES, atMs);
  }

  /**
   * Arm one silence alarm per prayer time. The restore for each is scheduled by
   * the receiver the moment it silences, so the two can never drift apart.
   */
  static void arm(Context context, long[] times, int durationMin) {
    disarm(context);
    for (long at : times) {
      if (at <= System.currentTimeMillis()) continue;
      Intent intent = new Intent(context, SilentModeReceiver.class);
      intent.setAction(SilentModeReceiver.ACTION_SILENCE);
      intent.putExtra(SilentModeReceiver.EXTRA_DURATION_MIN, durationMin);
      intent.putExtra(SilentModeReceiver.EXTRA_UNTIL, at + durationMin * 60_000L);
      set(context, at, pending(context, at, 0, intent));
      remember(context, KEY_ARMED, at);
    }
  }

  static void disarm(Context context) {
    AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
    SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    for (String key : new String[] {KEY_ARMED, KEY_RESTORES}) {
      for (long at : read(context, key)) {
        if (am != null) {
          for (int salt = 0; salt < 2; salt++) {
            Intent intent = new Intent(context, SilentModeReceiver.class);
            intent.setAction(salt == 0 ? SilentModeReceiver.ACTION_SILENCE : SilentModeReceiver.ACTION_RESTORE);
            PendingIntent pi = pending(context, at, salt, intent);
            am.cancel(pi);
            pi.cancel();
          }
        }
      }
    }
    prefs.edit().remove(KEY_ARMED).remove(KEY_RESTORES).apply();
  }

  static int armedCount(Context context) {
    return read(context, KEY_ARMED).size();
  }

  private static void remember(Context context, String key, long at) {
    SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    String current = prefs.getString(key, "");
    prefs.edit().putString(key, current.isEmpty() ? String.valueOf(at) : current + "," + at).apply();
  }

  private static List<Long> read(Context context, String key) {
    SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    List<Long> out = new ArrayList<>();
    for (String part : prefs.getString(key, "").split(",")) {
      if (part.isEmpty()) continue;
      try {
        out.add(Long.parseLong(part));
      } catch (NumberFormatException ignored) {
        /* skip a corrupt entry rather than lose the rest */
      }
    }
    return out;
  }
}
