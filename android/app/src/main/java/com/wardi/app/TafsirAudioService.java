package com.wardi.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import java.io.File;
import java.util.ArrayList;
import java.util.List;

/**
 * Plays an ordered list of tracks as a foreground media service: it keeps
 * playing when the app is left or the phone is locked, and shows notification
 * + lock-screen controls through a MediaSession.
 *
 * Two callers share it. The tafsir player passes local mp3 files the user
 * downloaded; the adhkar player passes the https URLs of the recordings it
 * streams. A track is told apart by its prefix, so one service covers both and
 * only one thing is ever heard at a time.
 */
public class TafsirAudioService extends Service {
  public interface Listener {
    void onState(int sura, int index, int count, String state, String message);
    /** Playback position, published twice a second while a track plays. */
    default void onPosition(int sura, int positionMs, int durationMs) {}
  }

  public static final String ACTION_PLAY = "com.wardi.app.tafsir.PLAY";
  public static final String ACTION_TOGGLE = "com.wardi.app.tafsir.TOGGLE";
  public static final String ACTION_PAUSE = "com.wardi.app.tafsir.PAUSE";
  public static final String ACTION_RESUME = "com.wardi.app.tafsir.RESUME";
  public static final String ACTION_NEXT = "com.wardi.app.tafsir.NEXT";
  public static final String ACTION_PREV = "com.wardi.app.tafsir.PREV";
  public static final String ACTION_STOP = "com.wardi.app.tafsir.STOP";
  private static final String CHANNEL = "wardi_tafsir_audio";
  private static final int NOTIF_ID = 5107;

  public static volatile Listener listener;
  public static volatile int curSura = 0;
  public static volatile int curIndex = 0;
  public static volatile int curCount = 0;
  public static volatile String curState = "stopped";

  /** File paths or https URLs, in play order. */
  private final List<String> tracks = new ArrayList<>();
  private String title = "";
  /** Shown in the notification under the title; who is being recited. */
  private String source = "";
  /** Restart the queue when the last track ends (adhkar repetition). */
  private boolean loop = false;
  /** Set when a track started because the queue wrapped, so the state event
      can tell the page a repetition just finished. */
  private boolean wrapped = false;
  private int sura = 0;
  private int index = 0;
  private MediaPlayer player;
  private MediaSession session;
  private AudioManager audio;
  private AudioFocusRequest focusRequest;
  private PowerManager.WakeLock wake;
  private boolean wantPlaying = false;
  private boolean pausedByFocus = false;
  private boolean noisyRegistered = false;
  private final Handler ticker = new Handler(Looper.getMainLooper());
  private final Runnable tick = new Runnable() {
    @Override public void run() {
      MediaPlayer p = player;
      if (p != null && wantPlaying) {
        try {
          int pos = p.getCurrentPosition();
          int dur = p.getDuration();
          Listener l = listener;
          if (l != null) l.onPosition(sura, pos, dur);
        } catch (Exception ignored) { }
        ticker.postDelayed(this, 500);
      }
    }
  };

  private final BroadcastReceiver noisy = new BroadcastReceiver() {
    @Override
    public void onReceive(Context c, Intent i) {
      if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(i.getAction())) pause();
    }
  };

  private final AudioManager.OnAudioFocusChangeListener focusListener = change -> {
    if (change == AudioManager.AUDIOFOCUS_LOSS) {
      pause();
    } else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
      if (wantPlaying && player != null && player.isPlaying()) {
        pausedByFocus = true;
        pause();
      }
    } else if (change == AudioManager.AUDIOFOCUS_GAIN) {
      if (pausedByFocus) {
        pausedByFocus = false;
        resume();
      }
    }
  };

  @Override
  public void onCreate() {
    super.onCreate();
    audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
    PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
    wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "wardi:tafsir");
    wake.setReferenceCounted(false);
    session = new MediaSession(this, "WardiTafsir");
    session.setCallback(new MediaSession.Callback() {
      @Override public void onPlay() { resume(); }
      @Override public void onPause() { pause(); }
      @Override public void onSkipToNext() { step(1); }
      @Override public void onSkipToPrevious() { step(-1); }
      @Override public void onStop() { stopAll("stopped", ""); }
    });
    session.setActive(true);
    NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
    if (Build.VERSION.SDK_INT >= 26) {
      NotificationChannel ch = new NotificationChannel(CHANNEL, "Audio playback", NotificationManager.IMPORTANCE_LOW);
      ch.setShowBadge(false);
      nm.createNotificationChannel(ch);
    }
  }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    String action = intent != null ? intent.getAction() : null;
    if (ACTION_PLAY.equals(action)) {
      sura = intent.getIntExtra("sura", 0);
      title = intent.getStringExtra("title") == null ? "" : intent.getStringExtra("title");
      source = intent.getStringExtra("source") == null ? "" : intent.getStringExtra("source");
      loop = intent.getBooleanExtra("loop", false);
      wrapped = false;
      String[] paths = intent.getStringArrayExtra("paths");
      String[] urls = intent.getStringArrayExtra("urls");
      tracks.clear();
      if (paths != null) for (String p : paths) tracks.add(p);
      if (urls != null) for (String u : urls) tracks.add(u);
      index = Math.max(0, Math.min(intent.getIntExtra("index", 0), tracks.size() - 1));
      curSura = sura;
      curCount = tracks.size();
      // A foreground service must call startForeground promptly after start.
      showNotification(false);
      if (tracks.isEmpty()) {
        stopAll("error", "no tracks");
      } else {
        startTrack();
      }
    } else if (ACTION_TOGGLE.equals(action)) {
      if (wantPlaying) pause(); else resume();
    } else if (ACTION_PAUSE.equals(action)) {
      pause();
    } else if (ACTION_RESUME.equals(action)) {
      resume();
    } else if (ACTION_NEXT.equals(action)) {
      step(1);
    } else if (ACTION_PREV.equals(action)) {
      step(-1);
    } else if (ACTION_STOP.equals(action)) {
      stopAll("stopped", "");
    } else if (tracks.isEmpty()) {
      // Restarted by the system with nothing to play.
      stopSelf();
    }
    return START_NOT_STICKY;
  }

  private boolean requestFocus() {
    AudioAttributes attrs = new AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build();
    if (Build.VERSION.SDK_INT >= 26) {
      focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
          .setAudioAttributes(attrs)
          .setOnAudioFocusChangeListener(focusListener)
          .build();
      return audio.requestAudioFocus(focusRequest) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }
    return audio.requestAudioFocus(focusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
        == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
  }

  private void startTrack() {
    releasePlayer();
    if (index < 0 || index >= tracks.size()) {
      stopAll("ended", "");
      return;
    }
    String track = tracks.get(index);
    boolean remote = track.startsWith("http://") || track.startsWith("https://");
    if (!remote) {
      File f = new File(track);
      if (!f.exists() || f.length() == 0) {
        stopAll("error", "missing file " + f.getName());
        return;
      }
    }
    try {
      player = new MediaPlayer();
      player.setAudioAttributes(new AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_MEDIA)
          .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
          .build());
      player.setWakeMode(getApplicationContext(), PowerManager.PARTIAL_WAKE_LOCK);
      player.setDataSource(remote ? track : new File(track).getAbsolutePath());
      player.setOnCompletionListener(mp -> onTrackDone());
      player.setOnErrorListener((mp, what, extra) -> {
        stopAll("error", "playback error " + what);
        return true;
      });
      player.setOnPreparedListener(mp -> {
        if (!requestFocus()) {
          stopAll("error", "audio focus denied");
          return;
        }
        try {
          mp.start();
        } catch (Exception e) {
          stopAll("error", String.valueOf(e.getMessage()));
          return;
        }
        wantPlaying = true;
        pausedByFocus = false;
        if (!wake.isHeld()) wake.acquire(6 * 60 * 60 * 1000L);
        if (!noisyRegistered) {
          registerReceiver(noisy, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
          noisyRegistered = true;
        }
        publish("playing", wrapped ? "repeat" : "");
        wrapped = false;
        ticker.removeCallbacks(tick);
        ticker.post(tick);
      });
      if (remote) player.prepareAsync();
      else player.prepare();
    } catch (Exception e) {
      stopAll("error", String.valueOf(e.getMessage()));
    }
  }

  /** One track finished: advance, wrap when looping, or stop. */
  private void onTrackDone() {
    if (index + 1 < tracks.size()) {
      index++;
      startTrack();
      return;
    }
    if (loop && !tracks.isEmpty()) {
      index = 0;
      wrapped = true;
      startTrack();
      return;
    }
    stopAll("ended", "");
  }

  private void pause() {
    if (player == null) return;
    try {
      if (player.isPlaying()) player.pause();
    } catch (Exception ignored) { }
    wantPlaying = false;
    publish("paused", "");
  }

  private void resume() {
    if (player == null) return;
    if (!requestFocus()) return;
    try {
      player.start();
      wantPlaying = true;
      publish("playing", "");
      ticker.removeCallbacks(tick);
      ticker.post(tick);
    } catch (Exception e) {
      stopAll("error", String.valueOf(e.getMessage()));
    }
  }

  private void step(int delta) {
    int next = index + delta;
    if (next < 0 || next >= tracks.size()) return;
    index = next;
    startTrack();
  }

  private void releasePlayer() {
    ticker.removeCallbacks(tick);
    if (player != null) {
      try { player.release(); } catch (Exception ignored) { }
      player = null;
    }
  }

  private void stopAll(String state, String message) {
    releasePlayer();
    wantPlaying = false;
    if (wake != null && wake.isHeld()) wake.release();
    if (noisyRegistered) {
      try { unregisterReceiver(noisy); } catch (Exception ignored) { }
      noisyRegistered = false;
    }
    if (Build.VERSION.SDK_INT >= 26 && focusRequest != null) audio.abandonAudioFocusRequest(focusRequest);
    else audio.abandonAudioFocus(focusListener);
    curState = state;
    Listener l = listener;
    if (l != null) l.onState(sura, index, tracks.size(), state, message);
    stopForeground(true);
    stopSelf();
  }

  private void publish(String state, String message) {
    curSura = sura;
    curIndex = index;
    curCount = tracks.size();
    curState = state;
    boolean playing = "playing".equals(state);
    PlaybackState.Builder pb = new PlaybackState.Builder()
        .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
            | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS
            | PlaybackState.ACTION_STOP)
        .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, 0, playing ? 1f : 0f);
    session.setPlaybackState(pb.build());
    showNotification(playing);
    Listener l = listener;
    if (l != null) l.onState(sura, index, tracks.size(), state, message);
  }

  private PendingIntent actionIntent(String action, int req) {
    Intent i = new Intent(this, TafsirAudioService.class).setAction(action);
    return PendingIntent.getService(this, req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
  }

  private void showNotification(boolean playing) {
    Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    PendingIntent content = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
    b.setSmallIcon(R.drawable.ic_stat_wardi)
        .setContentTitle(title)
        .setContentText((tracks.size() > 1 ? (index + 1) + " / " + tracks.size() + " · " : "")
            + (source.isEmpty() ? "mp3quran.net" : source))
        .setContentIntent(content)
        .setOnlyAlertOnce(true)
        .setOngoing(playing)
        .setVisibility(Notification.VISIBILITY_PUBLIC)
        .addAction(new Notification.Action.Builder(android.R.drawable.ic_media_previous, "prev", actionIntent(ACTION_PREV, 1)).build())
        .addAction(new Notification.Action.Builder(playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
            playing ? "pause" : "play", actionIntent(ACTION_TOGGLE, 2)).build())
        .addAction(new Notification.Action.Builder(android.R.drawable.ic_media_next, "next", actionIntent(ACTION_NEXT, 3)).build())
        .addAction(new Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel, "stop", actionIntent(ACTION_STOP, 4)).build())
        .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2));
    Notification n = b.build();
    if (Build.VERSION.SDK_INT >= 29) {
      startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
    } else {
      startForeground(NOTIF_ID, n);
    }
  }

  @Override
  public void onDestroy() {
    releasePlayer();
    if (wake != null && wake.isHeld()) wake.release();
    if (noisyRegistered) {
      try { unregisterReceiver(noisy); } catch (Exception ignored) { }
    }
    if (session != null) {
      session.setActive(false);
      session.release();
    }
    super.onDestroy();
  }

  @Override
  public IBinder onBind(Intent intent) {
    return null;
  }
}
