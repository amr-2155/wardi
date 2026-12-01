package com.wardi.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Saves a backup file somewhere the user can actually find it.
 *
 * Why this exists: the web build exports a backup by handing a blob to a
 * download link, which works in a browser. Android System WebView has no
 * download handler, so inside the app that link silently saved nothing — a
 * backup button that produces no backup. This plugin writes the same bytes to
 * the phone's Downloads folder through MediaStore (Android 10 and newer) and
 * falls back to the app's external files directory on older releases, then
 * returns the location so the UI can tell the user where the file went.
 *
 * It also answers `share`: the same JSON written into the app's cache and
 * handed to Android's share sheet, so a backup can leave the phone (Drive,
 * WhatsApp, mail) without any storage permission or a manual file hunt.
 */
@CapacitorPlugin(name = "WardiBackup")
public class WardiBackupPlugin extends Plugin {

  @PluginMethod
  public void save(PluginCall call) {
    String name = call.getString("name", "wardi-backup.json");
    String data = call.getString("data");
    if (data == null || data.isEmpty()) {
      call.reject("empty backup");
      return;
    }
    // Keep the file name safe: it becomes a display name in Downloads.
    name = name.replaceAll("[^A-Za-z0-9._-]", "_");
    if (!name.endsWith(".json")) name = name + ".json";

    try {
      String where;
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        ContentValues values = new ContentValues();
        values.put(MediaStore.Downloads.DISPLAY_NAME, name);
        values.put(MediaStore.Downloads.MIME_TYPE, "application/json");
        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        values.put(MediaStore.Downloads.IS_PENDING, 1);
        ContentResolver resolver = getContext().getContentResolver();
        Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) {
          call.reject("could not create the file in Downloads");
          return;
        }
        try (OutputStream out = resolver.openOutputStream(uri)) {
          if (out == null) {
            call.reject("could not open the new file");
            return;
          }
          out.write(data.getBytes(StandardCharsets.UTF_8));
        }
        values.clear();
        values.put(MediaStore.Downloads.IS_PENDING, 0);
        resolver.update(uri, values, null, null);
        where = "Downloads/" + name;
      } else {
        File dir = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (dir == null) dir = getContext().getFilesDir();
        if (!dir.exists() && !dir.mkdirs()) {
          call.reject("could not create the backup folder");
          return;
        }
        File target = new File(dir, name);
        try (FileOutputStream out = new FileOutputStream(target)) {
          out.write(data.getBytes(StandardCharsets.UTF_8));
        }
        where = target.getAbsolutePath();
      }
      JSObject result = new JSObject();
      result.put("path", where);
      call.resolve(result);
    } catch (Exception e) {
      call.reject(e.getMessage() == null ? "could not save the backup" : e.getMessage());
    }
  }

  /**
   * Share the backup through Android's own chooser.
   *
   * The file goes into the app cache and is exposed through the FileProvider
   * already declared in the manifest, so no storage permission is needed and
   * the receiving app only gets read access to this one file. Resolves as soon
   * as the chooser is on screen; the user picking (or cancelling) a target is
   * their business, not an error.
   */
  @PluginMethod
  public void share(PluginCall call) {
    String name = call.getString("name", "wardi-backup.json");
    String data = call.getString("data");
    if (data == null || data.isEmpty()) {
      call.reject("empty backup");
      return;
    }
    name = name.replaceAll("[^A-Za-z0-9._-]", "_");
    if (!name.endsWith(".json")) name = name + ".json";

    try {
      File dir = new File(getContext().getCacheDir(), "backups");
      if (!dir.exists() && !dir.mkdirs()) {
        call.reject("could not create the share folder");
        return;
      }
      File target = new File(dir, name);
      try (FileOutputStream out = new FileOutputStream(target)) {
        out.write(data.getBytes(StandardCharsets.UTF_8));
      }
      Uri uri =
          FileProvider.getUriForFile(
              getContext(), getContext().getPackageName() + ".fileprovider", target);

      Intent send = new Intent(Intent.ACTION_SEND);
      send.setType("application/json");
      send.putExtra(Intent.EXTRA_STREAM, uri);
      send.putExtra(Intent.EXTRA_SUBJECT, name);
      send.putExtra(Intent.EXTRA_TEXT, "Wardi backup");
      send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

      // A null title lets the system chooser use its own localized heading.
      Intent chooser = Intent.createChooser(send, null);
      chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
      getContext().startActivity(chooser);

      JSObject result = new JSObject();
      result.put("shared", true);
      call.resolve(result);
    } catch (Exception e) {
      call.reject(e.getMessage() == null ? "could not share the backup" : e.getMessage());
    }
  }
}
