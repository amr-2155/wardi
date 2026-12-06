package com.wardi.app;

import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.VideoView;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import androidx.lifecycle.Lifecycle;
import androidx.lifecycle.LifecycleEventObserver;

import com.getcapacitor.BridgeActivity;

/**
 * Plays the bundled start-up animation over the WebView, once per app process.
 *
 * <p>Why native and not a web route: the WebView cannot paint anything before
 * the bundle is parsed, so a web splash still shows the blank window behind it.
 * Here the animation is the first thing the window draws, on top of the app
 * that is loading underneath it.
 *
 * <p>The launch theme paints the video's own background colour (see
 * {@code drawable/splash_launch.xml}), so the hand-off from the system window to
 * the video surface has no white or teal frame in between.
 *
 * <p>The clip covers the screen instead of fitting inside it: a phone taller
 * than 9:16 would otherwise show a band of bare window at the bottom and a hard
 * seam where the video ends. The video is centre-cropped, and its own background
 * is what reaches every edge.
 *
 * <p>It is muted by design: the start-up animation has no sound, and the adhan
 * and the reminders must not be competing with it.
 *
 * <p>Cold start only: {@link #playedThisProcess} survives a warm resume, so
 * returning to the app from the background never replays it.
 *
 * <p>It never stalls the start either. The WebView loads while the video plays;
 * the overlay lifts when both the video has finished and the page has reported
 * itself complete, and a hard cap releases it anyway.
 */
final class SplashVideoOverlay {

  /** Matches the background of res/raw/splash_video.mp4 (#06100D). */
  private static final int SPLASH_COLOR = 0xFF06100D;

  /** Hard cap: the overlay never outlives this, even if the WebView is slow. */
  private static final long MAX_HOLD_MS = 6500L;

  private static final long FADE_MS = 220L;
  private static final long READY_POLL_MS = 120L;

  private static boolean playedThisProcess;

  /** Returns the overlay so the activity can detach it, or null when skipped. */
  static SplashVideoOverlay showOnce(BridgeActivity activity, boolean coldStart) {
    if (!coldStart || playedThisProcess) return null;
    playedThisProcess = true;
    SplashVideoOverlay overlay = new SplashVideoOverlay(activity);
    overlay.start();
    return overlay;
  }

  private final BridgeActivity activity;
  private final Handler handler = new Handler(Looper.getMainLooper());
  private FrameLayout holder;
  private boolean dismissed;

  private SplashVideoOverlay(BridgeActivity activity) {
    this.activity = activity;
  }

  private void start() {
    ViewGroup root = activity.findViewById(android.R.id.content);
    if (root == null) return;

    activity
        .getLifecycle()
        .addObserver(
            (LifecycleEventObserver)
                (source, event) -> {
                  if (event == Lifecycle.Event.ON_DESTROY) detach();
                });

    holder = new FrameLayout(activity);
    holder.setBackgroundColor(SPLASH_COLOR);
    // Swallow taps aimed at the app underneath while the animation runs.
    holder.setClickable(true);

    CoverVideoView video = new CoverVideoView(activity);
    FrameLayout.LayoutParams videoParams =
        new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    videoParams.gravity = Gravity.CENTER;
    holder.addView(video, videoParams);

    root.addView(
        holder,
        new ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

    setSystemBarsVisible(false);

    video.setVideoURI(
        Uri.parse("android.resource://" + activity.getPackageName() + "/" + R.raw.splash_video));
    video.setOnPreparedListener(mp -> {
      mp.setLooping(false);
      // Muted: no audio track ships with the clip, and this makes it certain.
      mp.setVolume(0f, 0f);
      video.setVideoSize(mp.getVideoWidth(), mp.getVideoHeight());
      video.start();
    });
    video.setOnErrorListener((mp, what, extra) -> {
      dismiss();
      return true;
    });
    video.setOnCompletionListener(mp -> waitForWebViewThenDismiss());

    handler.postDelayed(this::waitForWebViewThenDismiss, MAX_HOLD_MS);
  }

  /**
   * The animation ends before the app can be useful on a cold start, so the
   * overlay waits for the page to report itself complete instead of uncovering
   * a half-painted screen.
   */
  private void waitForWebViewThenDismiss() {
    if (dismissed) return;
    WebView web = activity.getBridge() == null ? null : activity.getBridge().getWebView();
    if (web == null) {
      dismiss();
      return;
    }
    web.evaluateJavascript(
        "document.readyState",
        value -> {
          if (dismissed) return;
          if (value != null && value.contains("complete")) dismiss();
          else handler.postDelayed(this::waitForWebViewThenDismiss, READY_POLL_MS);
        });
  }

  private void dismiss() {
    if (dismissed || holder == null) return;
    dismissed = true;
    setSystemBarsVisible(true);
    holder
        .animate()
        .alpha(0f)
        .setDuration(FADE_MS)
        .withEndAction(
            () -> {
              ViewGroup parent = (ViewGroup) holder.getParent();
              if (parent != null) parent.removeView(holder);
            })
        .start();
  }

  /** Called from the activity so a destroyed window never keeps a handler. */
  void detach() {
    handler.removeCallbacksAndMessages(null);
    dismissed = true;
    if (holder != null) {
      ViewGroup parent = (ViewGroup) holder.getParent();
      if (parent != null) parent.removeView(holder);
    }
  }

  private void setSystemBarsVisible(boolean visible) {
    WindowInsetsControllerCompat controller =
        WindowCompat.getInsetsController(activity.getWindow(), activity.getWindow().getDecorView());
    if (visible) controller.show(WindowInsetsCompat.Type.systemBars());
    else controller.hide(WindowInsetsCompat.Type.systemBars());
  }

  /**
   * A VideoView that scales the clip to cover its parent (centre crop) instead
   * of fitting inside it, so a screen taller or wider than the clip never shows
   * a band of bare window. The parent clips the overflow.
   */
  private static final class CoverVideoView extends VideoView {
    private int videoW;
    private int videoH;

    CoverVideoView(Context context) {
      super(context);
    }

    void setVideoSize(int w, int h) {
      videoW = w;
      videoH = h;
      requestLayout();
    }

    @Override
    protected void onMeasure(int widthMeasureSpec, int heightMeasureSpec) {
      int parentW = MeasureSpec.getSize(widthMeasureSpec);
      int parentH = MeasureSpec.getSize(heightMeasureSpec);
      if (videoW <= 0 || videoH <= 0 || parentW <= 0 || parentH <= 0) {
        setMeasuredDimension(Math.max(parentW, 1), Math.max(parentH, 1));
        return;
      }
      float scale = Math.max(parentW / (float) videoW, parentH / (float) videoH);
      setMeasuredDimension(Math.round(videoW * scale), Math.round(videoH * scale));
    }
  }
}
