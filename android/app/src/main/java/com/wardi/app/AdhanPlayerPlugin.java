package com.wardi.app;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.Uri;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Plays the adhan on the alarm stream.
 *
 * Why this exists: the adhan was played by an <audio> element in the WebView,
 * which the system mixes on the MUSIC stream at the media volume. A reader who
 * turns the phone's volume up is turning up the ring/alarm volume, and the
 * adhan stayed quiet -- the same sound the notification channels already get
 * right, because they are created with USAGE_ALARM. This plugin gives the
 * in-app adhan the same attributes, so both paths sound the same and both
 * follow the alarm volume.
 */
@CapacitorPlugin(name = "AdhanPlayer")
public class AdhanPlayerPlugin extends Plugin {

  private MediaPlayer player;
  private AudioManager audioManager;

  @PluginMethod
  public void play(PluginCall call) {
    String file = call.getString("file", "adhan");
    stopPlayback();

    Context ctx = getContext();
    int resId = ctx.getResources().getIdentifier(file, "raw", ctx.getPackageName());
    if (resId == 0) {
      call.reject("sound not found: " + file);
      return;
    }

    try {
      audioManager = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
      if (audioManager != null) {
        // Transient gain: the adhan takes the stream for its duration and lets
        // whatever was playing resume afterwards.
        audioManager.requestAudioFocus(
            null,
            AudioManager.STREAM_ALARM,
            AudioManager.AUDIOFOCUS_GAIN_TRANSIENT);
      }

      player = new MediaPlayer();
      player.setAudioAttributes(
          new AudioAttributes.Builder()
              .setUsage(AudioAttributes.USAGE_ALARM)
              .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
              .build());
      player.setDataSource(
          ctx, Uri.parse("android.resource://" + ctx.getPackageName() + "/" + resId));
      player.setOnCompletionListener(mp -> stopPlayback());
      player.setOnErrorListener((mp, what, extra) -> {
        stopPlayback();
        return true;
      });
      player.prepare();
      player.start();

      JSObject result = new JSObject();
      result.put("playing", true);
      call.resolve(result);
    } catch (Exception ex) {
      stopPlayback();
      call.reject(ex.getLocalizedMessage());
    }
  }

  @PluginMethod
  public void stop(PluginCall call) {
    stopPlayback();
    call.resolve();
  }

  private void stopPlayback() {
    if (player != null) {
      try {
        if (player.isPlaying()) player.stop();
      } catch (IllegalStateException ignored) {
        // already stopped: nothing to do
      }
      try {
        player.release();
      } catch (Exception ignored) {
        // release is best-effort
      }
      player = null;
    }
    if (audioManager != null) {
      try {
        audioManager.abandonAudioFocus(null);
      } catch (Exception ignored) {
        // focus was never granted
      }
      audioManager = null;
    }
  }

  @Override
  protected void handleOnDestroy() {
    stopPlayback();
  }
}
