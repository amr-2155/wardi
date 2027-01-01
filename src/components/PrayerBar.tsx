"use client";

import { Bell, ChevronLeft, Moon, Sun, Volume2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { usePrayer, type PrayerAlert } from "@/components/providers/PrayerProvider";
import { useLocale } from "@/lib/locale";
import { nearestPlace } from "@/lib/places";
import {
  formatTime,
  humanizeDuration,
  PRAYER_LABELS,
  PRAYER_ORDER,
  splitDuration,
  type PrayerId,
} from "@/lib/prayer";

function PrayerIcon({ prayer }: { prayer: PrayerId }) {
  const isDay = prayer === "sunrise" || prayer === "dhuhr" || prayer === "asr";
  return isDay ? <Sun size={13} className="text-gold" /> : <Moon size={13} className="text-gold" />;
}

export function PrayerBar({ onOpenPrayer }: { onOpenPrayer: () => void }) {
  const { t, locale } = useLocale();
  const {
    settings,
    coords,
    locationStatus,
    requestLocation,
    today,
    next,
    current,
    alert,
    dismissAlert,
    playing,
    testAdhan,
    stopPlayback,
  } = usePrayer();

  const arabicDigits = locale === "ar";

  const near = nearestPlace(coords.latitude, coords.longitude);
  const placeName = near ? (locale === "ar" ? near.place.ar : near.place.en) : null;

  /* One tap on the card opens the prayer screen; the card itself only counts
     down and shows where the next adhan lands. */
  const openPrayer = () => {
    if (alert) {
      dismissAlert();
      return;
    }
    onOpenPrayer();
  };

  if (!settings.enabled) return null;

  const parts = next ? splitDuration(next.secondsTo) : null;
  const includeSec = !parts || (parts.days === 0 && parts.hours === 0);
  // The next adhan after today (Isha passed) belongs to tomorrow.
  const nextIsAnotherDay = next
    ? new Date(next.time).toDateString() !== new Date().toDateString()
    : false;

  const countdownLabel = next && parts ? humanizeDuration(parts, locale, includeSec) : "";
  const morning = next?.prayer === "dhuhr" || next?.prayer === "asr";

  let progress = 0;
  if (next && today) {
    const nowTs = next.time.getTime() - next.secondsTo * 1000;
    const prevTs =
      current && today[current] ? today[current].getTime() : new Date(nowTs).setHours(0, 0, 0, 0);
    const total = Math.max(1, next.time.getTime() - prevTs);
    progress = Math.min(100, Math.max(0, ((nowTs - prevTs) / total) * 100));
  }
  const leadingIcon =
    next?.prayer === "sunrise"
      ? { icon: <Sun size={15} className="text-gold" />, tone: "bg-gold-soft" }
      : morning
        ? { icon: <Sun size={15} className="text-gold" />, tone: "bg-primary-soft" }
        : { icon: <Moon size={15} className="text-gold" />, tone: "bg-primary-soft" };

  const iqama = settings.iqamaOffsetMin;

  return (
    <div className="relative z-20 mb-4">
      {/* NOTE: a div (not a button) on purpose — the card contains an inner
          location <button>, and button-in-button breaks hydration. */}
      <div
        role="button"
        tabIndex={0}
        onClick={openPrayer}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openPrayer();
          }
        }}
        aria-label={t("prayer.barLabel")}
        className="w-full cursor-pointer overflow-hidden rounded-3xl border border-line bg-surface text-start shadow-sm transition-all duration-300 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        {/* accent line */}
        <div className="h-[2px] w-full bg-gradient-to-l from-gold/60 via-gold/20 to-primary/10" />

        {/* header row */}
        <div className="flex items-center gap-3 px-4 py-3">
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-2xl ${leadingIcon.tone}`}
          >
            {leadingIcon.icon}
          </span>

          {next && next.secondsTo > 0 ? (
            <>
              <span className="min-w-0 flex-1">
                <span className="block text-[10px] font-black uppercase tracking-wide text-muted">
                  {t("prayer.next")}
                </span>
                <span
                  key={next.prayer}
                  className="block truncate text-lg font-black leading-tight text-ink animate-fade-up"
                >
                  {t(PRAYER_LABELS[next.prayer])}
                  {nextIsAnotherDay ? " " : ""}
                  {/* The card counts down to the next adhan, which after Isha is
                      tomorrow's Fajr: saying so keeps it from reading as a
                      contradiction with today's list right below. */}
                  {nextIsAnotherDay && (
                    <span className="ms-1.5 align-middle text-[10px] font-bold text-muted">
                      {t("prayer.tomorrow")}
                    </span>
                  )}
                </span>
                {/* The countdown answers "how long do I have"; the clock time
                    is the anchor it counts down to. The old card hung the
                    "time remaining" label on the clock time instead. */}
                <span className="mt-0.5 block text-[13.5px] font-black leading-tight tabular-nums text-primary-ink">
                  {countdownLabel}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end">
                <span className="text-[15px] font-black leading-tight tabular-nums text-ink">
                  {formatTime(next.time, arabicDigits)}
                </span>
                <span className="text-[10px] font-bold text-muted">{t("prayer.adhanAt")}</span>
              </span>
            </>
          ) : (
            <span className="min-w-0 flex-1">
              <span
                key={next?.prayer}
                className="block truncate text-lg font-black leading-tight text-ink animate-fade-up"
              >
                {next ? t(PRAYER_LABELS[next.prayer]) : "—"}
              </span>
              <span className="text-xs font-black text-gold-strong">{t("prayer.now")}</span>
            </span>
          )}

          <ChevronLeft size={16} className="shrink-0 text-muted" />
        </div>

        {/* How much of this interval has passed. The strip used to sit flush on
            the bottom edge, where the card's rounded corner swallowed all but a
            dark sliver of it; an inset track survives the corner and reads as a
            meter instead of a glitch. */}
        {next && next.secondsTo > 0 && (
          <div className="px-4 pb-3">
            <div className="h-1 w-full overflow-hidden rounded-full bg-surface-3">
              <div
                className="h-full rounded-full bg-gradient-to-l from-gold to-primary transition-[width] duration-1000 ease-linear"
                style={{ width: `${Math.max(2, progress)}%` }}
              />
            </div>
          </div>
        )}

      </div>

      {alert && <AlertBanner alert={alert} onClose={dismissAlert} />}
    </div>
  );
}

function AlertBanner({ alert, onClose }: { alert: PrayerAlert; onClose: () => void }) {
  const { t } = useLocale();
  const isAdhan = alert.kind === "adhan";
  const isIqama = alert.kind === "iqama" || alert.kind === "iqamaReminder";
  const iconTone = isAdhan
    ? "bg-gold text-primary-deep"
    : isIqama
      ? "bg-info-soft text-info"
      : "bg-success-soft text-success";
  const barTone = isAdhan ? "bg-gold" : isIqama ? "bg-info" : "bg-success";
  const title = t(alert.title);
  return (
    <div
      role="alert"
      className="animate-scale-in-soft fixed inset-x-4 top-4 z-50 mx-auto max-w-lg overflow-hidden rounded-3xl border border-line bg-surface shadow-2xl"
    >
      <div className={`h-1.5 w-full ${barTone}`} />
      <div className="flex items-center gap-3 p-4">
        <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${iconTone}`}>
          {isAdhan ? <Volume2 size={20} /> : <Bell size={18} />}
        </span>
        <div className="min-w-0 flex-1 text-start">
          <p className="text-sm font-black text-ink">{title}</p>
          <p className="mt-0.5 text-xs font-bold text-muted">
            <AlertBody alert={alert} />
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("ui.close")}
          className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-muted transition before:absolute before:-inset-1.5 before:content-[''] active:scale-95"
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
}

function AlertBody({ alert }: { alert: PrayerAlert }) {
  const { t, locale } = useLocale();
  const prayerLabel = t(PRAYER_LABELS[alert.prayer]);
  const arabicDigits = locale === "ar";
  let body: string;
  switch (alert.kind) {
    case "adhan":
      // The provider puts a real message key in `body`: `adhan.playingBody`
      // when audio actually started, `adhan.playError` / `adhan.autoplayNote`
      // when it did not. Re-deriving the success text from `kind` here would
      // report the adhan as playing during a playback failure, so failures
      // are shown with the same params the provider used for the OS notification.
      body =
        alert.body === "adhan.playingBody"
          ? t("adhan.playingBody", {
              prayer: prayerLabel,
              time: formatTime(alert.time ?? new Date(), arabicDigits),
            })
          : t(alert.body, { prayer: prayerLabel, time: formatTime(alert.time ?? new Date(), arabicDigits) });
      break;
    case "reminder":
      // `alert.body` is already a resolved key (`prayer.reminderBody`), and
      // `prayer` is a fixed adhan prayer, so the label is used as the param.
      body = t(alert.body, { prayer: prayerLabel });
      break;
    case "iqamaReminder":
      body = t("iqama.soonBody", { prayer: prayerLabel });
      break;
    case "iqama":
      body = t("iqama.body", { prayer: prayerLabel });
      break;
  }
  return <>{body}</>;
}