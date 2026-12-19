package com.wardi.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioManager;
import android.os.Build;

/**
 * Auto-silent at prayer time.
 *
 * Two alarms per prayer: one that silences the phone when the prayer starts and
 * one that puts it back exactly as it was after the reader's chosen window. The
 * restore alarm is scheduled in the SAME breath as the silence, so a crash or a
 * force-stop cannot leave the phone silent; a second safety alarm fires a few
 * minutes later as a belt-and-braces path, the ongoing notification carries a
 * "restore now" action, and the app restores on open if the window has passed.
 *
 * The previous ringer mode is stored, never assumed: a phone that was already
 * silent stays silent, one on vibrate comes back on vibrate.
 *
 * Changing the interruption filter (Do Not Disturb) needs the notification
 * policy access the settings screen asks for. Without it the receiver does
 * nothing at all rather than pretending: a silent phone the reader cannot undo
 * is far worse than a missed silence.
 */
public class SilentModeReceiver extends BroadcastReceiver {

  public static final String ACTION_SILENCE = "com.wardi.app.SILENT_MODE_SILENCE";
  public static final String ACTION_RESTORE = "com.wardi.app.SILENT_MODE_RESTORE";
  public static final String EXTRA_DURATION_MIN = "durationMin";
  public static final String EXTRA_UNTIL = "untilMs";

  static final String PREFS = "wardi_silent_mode";
  static final String KEY_SAVED_MODE = "savedRingerMode";
  static final String KEY_UNTIL = "silentUntilMs";
  static final String CHANNEL = "wardi_silent_mode";
  static final int NOTIFICATION_ID = 7001;

  @Override
  public void onReceive(Context context, Intent intent) {
    if (intent == null) return;
    String action = intent.getAction();
    if (ACTION_SILENCE.equals(action)) silence(context, intent);
    else if (ACTION_RESTORE.equals(action)) restore(context);
  }

  /** True when the reader has granted Do Not Disturb access. */
  static boolean hasPolicyAccess(Context context) {
    NotificationManager nm =
        (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
    return nm != null && nm.isNotificationPolicyAccessGranted();
  }

  private static void silence(Context context, Intent intent) {
    /* No access, no silence: the whole promise of this feature is that it can
       be undone, and without the policy access the restore is not reliable. */
    if (!hasPolicyAccess(context)) return;
    AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
    if (audio == null) return;

    SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    /* A call in progress outranks a reminder: never touch the ringer then. */
    if (audio.getMode() == AudioManager.MODE_IN_CALL
        || audio.getMode() == AudioManager.MODE_IN_COMMUNICATION) {
      return;
    }

    int previous = audio.getRingerMode();
    long until =
        intent.getLongExtra(
            EXTRA_UNTIL, System.currentTimeMillis() + intent.getIntExtra(EXTRA_DURATION_MIN, 15) * 60_000L);
    /* Only remember the "before" state once: a second silence arriving while
       already silent must not overwrite it with SILENT. */
    if (prefs.getInt(KEY_SAVED_MODE, -1) < 0) {
      prefs.edit().putInt(KEY_SAVED_MODE, previous).putLong(KEY_UNTIL, until).apply();
    }

    try {
      audio.setRingerMode(AudioManager.RINGER_MODE_SILENT);
    } catch (SecurityException ignored) {
      return;
    }
    NotificationManager nm =
        (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
    if (nm != null) {
      try {
        nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_NONE);
      } catch (SecurityException ignored) {
        /* Policy access can be revoked between the check and the call. */
      }
    }

    postOngoing(context, until);
    SilentModeScheduler.scheduleRestore(context, until);
    /* Belt and braces: a second restore a few minutes later, in case the first
       alarm is lost to a reboot or a vendor's battery manager. */
    SilentModeScheduler.scheduleRestore(context, until + 5 * 60_000L);
  }

  /** Put the phone back exactly as it was, and take the notification away. */
  static void restore(Context context) {
    SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    int saved = prefs.getInt(KEY_SAVED_MODE, -1);
    AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
    if (audio != null && saved >= 0) {
      try {
        audio.setRingerMode(saved);
      } catch (SecurityException ignored) {
        /* Nothing else to try; the notification below still tells the reader. */
      }
    }
    if (audio != null && hasPolicyAccess(context)) {
      NotificationManager nm =
          (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
      if (nm != null) {
        try {
          nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_ALL);
        } catch (SecurityException ignored) {
          /* ignored */
        }
      }
    }
    prefs.edit().remove(KEY_SAVED_MODE).remove(KEY_UNTIL).apply();
    NotificationManager nm =
        (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
    if (nm != null) nm.cancel(NOTIFICATION_ID);
  }

  /** True while a silence window is open (used by the app on open). */
  static boolean isSilentNow(Context context) {
    SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    return prefs.getInt(KEY_SAVED_MODE, -1) >= 0;
  }

  private static void postOngoing(Context context, long until) {
    NotificationManager nm =
        (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
    if (nm == null) return;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      NotificationChannel channel =
          new NotificationChannel(CHANNEL, "الصمت وقت الصلاة", NotificationManager.IMPORTANCE_LOW);
      channel.setDescription("يمنع نسيان الصوت مكتوم بعد الصلاة");
      channel.setShowBadge(false);
      nm.createNotificationChannel(channel);
    }
    Intent restoreIntent = new Intent(context, SilentModeReceiver.class);
    restoreIntent.setAction(ACTION_RESTORE);
    int flags =
        PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
    PendingIntent restore = PendingIntent.getBroadcast(context, 7002, restoreIntent, flags);

    Notification.Builder builder =
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(context, CHANNEL)
            : new Notification.Builder(context);
    builder
        .setSmallIcon(R.drawable.ic_stat_wardi)
        .setContentTitle("الصوت مكتوم للصلاة")
        .setContentText("هيرجع لوحده. لو محتاج الصوت دلوقتي اضغط رجّع الصوت.")
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .addAction(
            new Notification.Action.Builder(null, "رجّع الصوت", restore).build())
        .setShowWhen(false);
    nm.notify(NOTIFICATION_ID, builder.build());
  }
}
