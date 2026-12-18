package com.wardi.app;

import android.content.Context;
import android.content.Intent;
import android.os.Build;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Tafsir audio bridge: on-demand per-surah download into the app's private
 * storage (never bundled in the APK), delete, and playback through
 * TafsirAudioService. Downloads are only accepted from https://*.mp3quran.net.
 */
@CapacitorPlugin(name = "TafsirAudio")
public class TafsirAudioPlugin extends Plugin {
  private final ExecutorService pool = Executors.newFixedThreadPool(2);
  private final Map<Integer, AtomicBoolean> cancels = new ConcurrentHashMap<>();

  @Override
  public void load() {
    super.load();
    TafsirAudioService.listener = new TafsirAudioService.Listener() {
      @Override
      public void onState(int sura, int index, int count, String state, String message) {
        JSObject o = new JSObject();
        o.put("sura", sura);
        o.put("index", index);
        o.put("count", count);
        o.put("state", state);
        o.put("message", message);
        notifyListeners("tafsirPlayback", o);
      }

      /* Position is what drives the adhkar progress bar. The tafsir player
         ignores it; only a sura it is showing is reported. */
      @Override
      public void onPosition(int sura, int positionMs, int durationMs) {
        JSObject o = new JSObject();
        o.put("sura", sura);
        o.put("position", positionMs);
        o.put("duration", durationMs);
        notifyListeners("tafsirPosition", o);
      }
    };
  }

  private File dir(int sura) {
    return new File(new File(getContext().getFilesDir(), "tafsir"), String.valueOf(sura));
  }

  private static boolean safeName(String n) {
    return n != null && n.matches("[0-9]{3}(-[0-9]{1,3}-[0-9]{1,3})?\\.mp3");
  }

  private static boolean safeBase(String b) {
    try {
      URL u = new URL(b);
      String h = u.getHost();
      return "https".equals(u.getProtocol()) && (h.equals("mp3quran.net") || h.endsWith(".mp3quran.net"));
    } catch (Exception e) {
      return false;
    }
  }

  @PluginMethod
  public void status(PluginCall call) {
    try {
      int sura = call.getInt("sura", 0);
      JSONArray files = new JSONArray(call.getArray("files").toString());
      File d = dir(sura);
      int done = 0;
      long bytes = 0;
      for (int i = 0; i < files.length(); i++) {
        JSONObject f = files.getJSONObject(i);
        File x = new File(d, f.getString("name"));
        if (safeName(f.getString("name")) && x.exists() && x.length() == f.getLong("size")) {
          done++;
          bytes += x.length();
        }
      }
      JSObject r = new JSObject();
      r.put("done", done);
      r.put("total", files.length());
      r.put("bytes", bytes);
      call.resolve(r);
    } catch (Exception e) {
      call.reject(String.valueOf(e.getMessage()));
    }
  }

  @PluginMethod
  public void download(PluginCall call) {
    final int sura = call.getInt("sura", 0);
    final String base;
    final List<String> names = new ArrayList<>();
    final List<Long> sizes = new ArrayList<>();
    try {
      base = call.getString("base");
      if (sura < 1 || sura > 114 || base == null || !safeBase(base)) {
        call.reject("bad request");
        return;
      }
      JSONArray files = new JSONArray(call.getArray("files").toString());
      for (int i = 0; i < files.length(); i++) {
        JSONObject f = files.getJSONObject(i);
        if (!safeName(f.getString("name"))) {
          call.reject("bad file name");
          return;
        }
        names.add(f.getString("name"));
        sizes.add(f.getLong("size"));
      }
    } catch (Exception e) {
      call.reject(String.valueOf(e.getMessage()));
      return;
    }
    if (cancels.containsKey(sura)) {
      call.resolve();
      return;
    }
    final AtomicBoolean cancel = new AtomicBoolean(false);
    cancels.put(sura, cancel);
    call.resolve();
    pool.execute(() -> runDownload(sura, base, names, sizes, cancel));
  }

  private void progress(int sura, long bytes, long total, String state, String message) {
    JSObject o = new JSObject();
    o.put("sura", sura);
    o.put("bytes", bytes);
    o.put("total", total);
    o.put("state", state);
    o.put("message", message);
    notifyListeners("tafsirProgress", o);
  }

  private void runDownload(int sura, String base, List<String> names, List<Long> sizes, AtomicBoolean cancel) {
    long total = 0;
    for (long s : sizes) total += s;
    long got = 0;
    File d = dir(sura);
    try {
      if (!d.exists() && !d.mkdirs()) throw new Exception("storage unavailable");
      for (int i = 0; i < names.size(); i++) {
        File target = new File(d, names.get(i));
        long size = sizes.get(i);
        if (target.exists() && target.length() == size) {
          got += size;
          continue;
        }
        File part = new File(d, names.get(i) + ".part");
        HttpURLConnection c = (HttpURLConnection) new URL(base + names.get(i)).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(20000);
        try {
          if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
          long fileGot = 0;
          long lastEmit = 0;
          try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(part)) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
              if (cancel.get()) throw new InterruptedException("canceled");
              out.write(buf, 0, n);
              fileGot += n;
              long now = System.currentTimeMillis();
              if (now - lastEmit > 250) {
                lastEmit = now;
                progress(sura, got + fileGot, total, "downloading", "");
              }
            }
          }
          if (fileGot != size) throw new Exception("size mismatch " + names.get(i));
          if (!part.renameTo(target)) throw new Exception("could not save file");
          got += size;
        } finally {
          c.disconnect();
          if (part.exists()) part.delete();
        }
      }
      progress(sura, total, total, "done", "");
    } catch (InterruptedException e) {
      progress(sura, got, total, "canceled", "");
    } catch (Exception e) {
      progress(sura, got, total, "error", String.valueOf(e.getMessage()));
    } finally {
      cancels.remove(sura);
    }
  }

  @PluginMethod
  public void cancel(PluginCall call) {
    AtomicBoolean c = cancels.get(call.getInt("sura", 0));
    if (c != null) c.set(true);
    call.resolve();
  }

  @PluginMethod
  public void remove(PluginCall call) {
    int sura = call.getInt("sura", 0);
    AtomicBoolean c = cancels.get(sura);
    if (c != null) c.set(true);
    if (TafsirAudioService.curSura == sura && !"stopped".equals(TafsirAudioService.curState)
        && !"ended".equals(TafsirAudioService.curState) && !"error".equals(TafsirAudioService.curState)) {
      sendToService(TafsirAudioService.ACTION_STOP, null);
    }
    File d = dir(sura);
    File[] list = d.listFiles();
    if (list != null) for (File f : list) f.delete();
    d.delete();
    call.resolve();
  }

  private void sendToService(String action, Intent extras) {
    Context ctx = getContext();
    Intent i = extras != null ? extras : new Intent();
    i.setClass(ctx, TafsirAudioService.class).setAction(action);
    if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i);
    else ctx.startService(i);
  }

  @PluginMethod
  public void play(PluginCall call) {
    try {
      int sura = call.getInt("sura", 0);
      JSArray names = call.getArray("names");
      String[] paths = new String[names.length()];
      for (int i = 0; i < paths.length; i++) {
        String n = names.getString(i);
        File f = new File(dir(sura), n);
        if (!safeName(n) || !f.exists() || f.length() == 0) {
          call.reject("missing file " + n);
          return;
        }
        paths[i] = f.getAbsolutePath();
      }
      Intent i = new Intent();
      i.putExtra("sura", sura);
      i.putExtra("title", call.getString("title", ""));
      i.putExtra("paths", paths);
      i.putExtra("index", call.getInt("index", 0));
      sendToService(TafsirAudioService.ACTION_PLAY, i);
      call.resolve();
    } catch (Exception e) {
      call.reject(String.valueOf(e.getMessage()));
    }
  }

  /**
   * Play a list of https recordings (the adhkar player). Same service as the
   * downloaded tafsir files, so background playback, the lock-screen controls
   * and the notification all come for free. `sura` is 0 here: that is how the
   * page tells an adhkar session apart from a tafsir surah.
   */
  @PluginMethod
  public void playUrls(PluginCall call) {
    try {
      JSArray urls = call.getArray("urls");
      if (urls == null || urls.length() == 0) {
        call.reject("no urls");
        return;
      }
      String[] list = new String[urls.length()];
      for (int i = 0; i < list.length; i++) {
        String u = urls.getString(i);
        if (u == null || !u.startsWith("https://")) {
          call.reject("bad url");
          return;
        }
        list[i] = u;
      }
      Intent i = new Intent();
      i.putExtra("sura", 0);
      i.putExtra("title", call.getString("title", ""));
      i.putExtra("source", call.getString("source", ""));
      i.putExtra("urls", list);
      i.putExtra("loop", Boolean.TRUE.equals(call.getBoolean("loop", false)));
      i.putExtra("index", call.getInt("index", 0));
      sendToService(TafsirAudioService.ACTION_PLAY, i);
      call.resolve();
    } catch (Exception e) {
      call.reject(String.valueOf(e.getMessage()));
    }
  }

  @PluginMethod
  public void control(PluginCall call) {
    String a = call.getString("action", "");
    String act = "pause".equals(a) ? TafsirAudioService.ACTION_PAUSE
        : "resume".equals(a) ? TafsirAudioService.ACTION_RESUME
        : "next".equals(a) ? TafsirAudioService.ACTION_NEXT
        : "prev".equals(a) ? TafsirAudioService.ACTION_PREV
        : "stop".equals(a) ? TafsirAudioService.ACTION_STOP : null;
    if (act == null) {
      call.reject("bad action");
      return;
    }
    if (!"stopped".equals(TafsirAudioService.curState) && !"ended".equals(TafsirAudioService.curState)
        && !"error".equals(TafsirAudioService.curState)) {
      sendToService(act, null);
    }
    call.resolve();
  }

  @PluginMethod
  public void playbackState(PluginCall call) {
    JSObject o = new JSObject();
    o.put("sura", TafsirAudioService.curSura);
    o.put("index", TafsirAudioService.curIndex);
    o.put("count", TafsirAudioService.curCount);
    o.put("state", TafsirAudioService.curState);
    call.resolve(o);
  }
}
