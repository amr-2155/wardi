package com.wardi.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;

/**
 * Creates the prayer notification channels natively, on the ALARM stream.
 *
 * Why native: Capacitor's LocalNotifications.createChannel can name a raw
 * sound but cannot choose the audio stream. Channels created from JS play on
 * USAGE_NOTIFICATION, which follows the phone's notification volume — on Amr's
 * device the adhan came out "صوتو واطي جدا" even at full alarm volume. A
 * channel's stream is fixed at creation, so these IDs (v3) are new; the JS side
 * deletes the older ones.
 *
 * Created here in onCreate, before any JS runs, so the channel exists with the
 * alarm attributes the first time a prayer notification is scheduled.
 */
final class PrayerChannels {
  static final String ADHAN = "wardi_adhan_v3";
  static final String IQAMA = "wardi_iqama_v3";
  static final String ALERT = "wardi_alert_v1";
  static final String ADHAN_MAADI = "wardi_adhan_maadi_v1";
  /* One channel per prayer for the "the prayer is near" reminder: a channel's
     sound is fixed at creation, and each prayer now has its own recording. */
  static final String ALERT_FAJR = "wardi_alert_fajr_v1";
  static final String ALERT_DHUHR = "wardi_alert_dhuhr_v1";
  static final String ALERT_ASR = "wardi_alert_asr_v1";
  static final String ALERT_MAGHRIB = "wardi_alert_maghrib_v1";
  static final String ALERT_ISHA = "wardi_alert_isha_v1";
  /* The salawat reminder: its own channel so its recording is the sound the
     notification plays, on the same alarm stream as the adhan. */
  static final String SALAWAT = "wardi_salawat_v1";
  /* The two other pre-prayer sounds the reader can pick: a calm chime with no
     speech, and the full adhan. Separate channels because a channel's sound
     cannot be changed after it is created. */
  static final String ALERT_CHIME = "wardi_alert_chime_v1";
  static final String ALERT_ADHAN = "wardi_alert_adhan_v1";

  private PrayerChannels() {}

  static void ensure(Context context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
    NotificationManager nm = context.getSystemService(NotificationManager.class);
    if (nm == null) return;
    create(nm, context, ADHAN, "الأذان", "صوت الأذان في موعده", R.raw.adhan);
    create(nm, context, IQAMA, "الإقامة", "صوت الإقامة في موعدها", R.raw.adhan);
    create(nm, context, ALERT, "تنبيه الصلاة", "تنبيه قبل الأذان بصوت مؤذن", R.raw.alert);
    create(nm, context, ADHAN_MAADI, "الأذان — المعادي", "أذان المعادي، القاهرة",
        R.raw.adhan_maadi);
    create(nm, context, ALERT_FAJR, "تنبيه قبل الفجر", "اقتربت صلاة الفجر",
        R.raw.alert_fajr);
    create(nm, context, ALERT_DHUHR, "تنبيه قبل الظهر", "اقتربت صلاة الظهر",
        R.raw.alert_dhuhr);
    create(nm, context, ALERT_ASR, "تنبيه قبل العصر", "اقتربت صلاة العصر",
        R.raw.alert_asr);
    create(nm, context, ALERT_MAGHRIB, "تنبيه قبل المغرب", "اقتربت صلاة المغرب",
        R.raw.alert_maghrib);
    create(nm, context, ALERT_ISHA, "تنبيه قبل العشاء", "اقتربت صلاة العشاء",
        R.raw.alert_isha);
    create(nm, context, SALAWAT, "الصلاة على النبي", "تذكير بالصلاة على النبي ﷺ",
        R.raw.salawat);
    create(nm, context, ALERT_CHIME, "تنبيه الصلاة — رنين", "رنين هادي قبل الأذان",
        R.raw.alert_chime);
    create(nm, context, ALERT_ADHAN, "تنبيه الصلاة — أذان", "الأذان كامل قبل الصلاة",
        R.raw.adhan);
  }

  private static void create(
      NotificationManager nm, Context context, String id, String name, String description,
      int soundRes) {
    NotificationChannel channel =
        new NotificationChannel(id, name, NotificationManager.IMPORTANCE_HIGH);
    channel.setDescription(description);
    channel.enableVibration(true);
    channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
    /* The adhan is a call to prayer, not a message: it has to be heard in
       do-not-disturb the way the phone's own alarm is. This needs the policy
       access the app already asks for; without it the system ignores the flag
       rather than failing, so the catch is belt and braces. */
    try {
      channel.setBypassDnd(true);
    } catch (SecurityException ignored) {
      // no policy access yet: the adhan still plays, it just respects DND
    }
    AudioAttributes attrs = new AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ALARM)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build();
    channel.setSound(
        Uri.parse("android.resource://" + context.getPackageName() + "/" + soundRes), attrs);
    nm.createNotificationChannel(channel);
  }
}
