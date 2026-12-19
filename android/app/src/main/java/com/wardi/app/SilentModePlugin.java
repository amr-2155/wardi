package com.wardi.app;

import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.net.Uri;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

/**
 * Bridge for the auto-silent feature.
 *
 * Everything that decides WHEN is in the web app; this class answers the three
 * questions only the OS can answer (is Do Not Disturb access granted, what is
 * the ringer doing right now, are alarms armed) and takes the schedule.
 */
@CapacitorPlugin(name = "SilentMode")
public class SilentModePlugin extends Plugin {

  @PluginMethod
  public void getState(PluginCall call) {
    Context context = getContext();
    AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
    JSObject out = new JSObject();
    out.put("hasAccess", SilentModeReceiver.hasPolicyAccess(context));
    out.put("ringerMode", audio == null ? -1 : audio.getRingerMode());
    out.put("silentNow", SilentModeReceiver.isSilentNow(context));
    out.put("armed", SilentModeScheduler.armedCount(context));
    call.resolve(out);
  }

  /** Open the system screen where Do Not Disturb access is granted. */
  @PluginMethod
  public void requestAccess(PluginCall call) {
    try {
      Intent intent = new Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS);
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      getContext().startActivity(intent);
      call.resolve(new JSObject().put("opened", true));
    } catch (Exception e) {
      call.resolve(new JSObject().put("opened", false));
    }
  }

  /**
   * Replace the armed schedule. `times` is the next two weeks of prayer
   * epochs; a time already in the past is skipped by the scheduler.
   */
  @PluginMethod
  public void arm(PluginCall call) {
    JSArray times = call.getArray("times");
    Integer duration = call.getInt("durationMin", 15);
    if (times == null) {
      call.reject("times required");
      return;
    }
    long[] epochs = new long[times.length()];
    for (int i = 0; i < times.length(); i++) {
      try {
        Object raw = times.get(i);
        epochs[i] = raw instanceof JSONObject
            ? ((JSONObject) raw).optLong("at", 0)
            : Long.parseLong(String.valueOf(raw));
      } catch (Exception e) {
        epochs[i] = 0;
      }
    }
    if (!SilentModeReceiver.hasPolicyAccess(getContext())) {
      call.resolve(new JSObject().put("armed", 0).put("reason", "no-access"));
      return;
    }
    SilentModeScheduler.arm(getContext(), epochs, duration == null ? 15 : duration);
    call.resolve(new JSObject().put("armed", SilentModeScheduler.armedCount(getContext())));
  }

  @PluginMethod
  public void disarm(PluginCall call) {
    SilentModeScheduler.disarm(getContext());
    SilentModeReceiver.restore(getContext());
    call.resolve(new JSObject().put("armed", 0));
  }

  /** The notification's "restore sound" action does the same thing natively. */
  @PluginMethod
  public void restoreNow(PluginCall call) {
    SilentModeReceiver.restore(getContext());
    call.resolve(new JSObject().put("silentNow", false));
  }
}
