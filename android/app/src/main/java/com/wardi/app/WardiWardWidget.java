package com.wardi.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;

/**
 * Today's ward: the pages, how many are read and how many are left.
 *
 * It draws from the payload the app pushes (see `WardiWidgetPlugin.syncWardWidget`)
 * and never computes anything itself. Every path here is guarded: a missing or
 * malformed payload leaves the widget on its static "open Wardi" state instead
 * of taking the launcher's host process down with it.
 */
public class WardiWardWidget extends AppWidgetProvider {

  @Override
  public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
    WardiWidgetRenderer.updateWard(context);
  }

  @Override
  public void onEnabled(Context context) {
    WardiWidgetRenderer.updateWard(context);
  }
}
