"use client";

import {
  IconAlert,
  IconCalendar,
  IconCheck,
  IconChevronDown,
  IconChevronLeft,
  IconClock,
  IconFlame,
  IconHifz,
  IconMoonStar,
  IconRead,
  IconShield,
  IconSliders,
  IconSparkle,
  IconStats,
  IconWardBook,
} from "@/components/wardi-icons";
import { useEffect, useMemo, useState } from "react";
import { ProgressRing } from "@/components/ProgressRing";
import { DatasetNotice } from "@/components/DatasetNotice";
import { PrayerBar } from "@/components/PrayerBar";
import { Chip, NumberField, Sheet } from "@/components/ui";
import { SurahBadge, VerseText } from "@/components/quran";
import { PaletteSwitcher } from "@/components/PaletteSwitcher";
import { formatLocaleDate, useLocale } from "@/lib/locale";
import { celebrateKhatma, celebrateWard } from "@/lib/haptics";
import type { CarryoverChoice, FullViewId, WardDay } from "@/lib/types";
import type { ReaderMode } from "@/components/SegmentedControl";
import type { WardData } from "@/hooks/useWardData";
import type { QuranData } from "@/hooks/useQuran";
import { defaultSession, saveLastPage, saveSession } from "@/lib/quran/mushafSession";
import { TAFSIR } from "@/data/quran";
import { isLastTenNights, isRamadan, todayHijri, upcomingOccasions } from "@/lib/hijri";
import { dayKey, hifzStreak, loadHifz, todayView, type HifzChapter } from "@/lib/hifz";
import { bedtimeDue, dismissBedtime } from "@/lib/bedtime";

/** The carryover card's saved state, with the local day it belongs to. */
function readCarryoverCard(): { day: string; open: boolean } | null {
  try {
    const raw = localStorage.getItem("ward:v2:carryover-card:v1");
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { day?: unknown; open?: unknown };
    return typeof parsed.day === "string" ? { day: parsed.day, open: parsed.open === true } : null;
  } catch {
    return null;
  }
}

/** The local calendar day the card's state is remembered against. */
function carryoverDayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function HomeView({
  data,
  quran,
  onOpen,
  onOpenTadabbur,
  onOpenAyah,
}: {
  data: WardData;
  quran: QuranData;
  onOpen: (view: FullViewId, mushafMode?: ReaderMode) => void;
  onOpenTadabbur: () => void;
  onOpenAyah: (ayahId: string) => void;
}) {
  const { t, locale } = useLocale();
  /* UI stats use Latin digits even in Arabic: Cairo's Eastern Arabic digits
     are strictly geometric (the one is a bare vertical bar, the two a
     hard-cornered stroke), and at display sizes they read as rendering
     artifacts rather than numbers. Quranic text keeps its own digits in
     the reader fonts. */
  const numStr = (v: number) => String(v);
  /* Today's memorisation, read once per dataset change: the card names the
     portion and the number of reviews due, and never invents either. */
  const hifz = useMemo(() => {
    const chapters: HifzChapter[] = (quran.dataset?.chapters ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      ayahCount: c.ayahCount,
    }));
    const state = loadHifz(chapters);
    const today = todayView(state, chapters, dayKey());
    const first = today.newGroups[0];
    const name = first ? (chapters.find((c) => c.id === first.surah)?.name ?? "") : "";
    const portion = first
      ? `${name} ${first.from === first.to ? String(first.from) : `${first.from}–${first.to}`}`
      : "";
    return {
      portion,
      reviews: today.due.length,
      done: today.newDone,
      streak: hifzStreak(state.progress, dayKey()),
    };
  }, [quran.dataset]);
  const [wardSheet, setWardSheet] = useState(false);
  /* The pre-sleep nudge. Re-evaluated every minute so the card appears when the
     late-reminder time passes while the app is open, and never twice in a day. */
  const [bedtimeTick, setBedtimeTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setBedtimeTick((v) => v + 1), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const bedtime = useMemo(
    () =>
      bedtimeDue({
        enabled: data.settings.lateReminderEnabled && data.settings.notificationsEnabled,
        time: data.settings.lateReminderTime,
        remaining: data.remainingPages,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      bedtimeTick,
      data.settings.lateReminderEnabled,
      data.settings.notificationsEnabled,
      data.settings.lateReminderTime,
      data.remainingPages,
    ],
  );
  /* Everything that is not one of the three daily actions lives behind this. */
  const [moreOpen, setMoreOpen] = useState(false);
  /* The colour wheel hangs under the title while it is open. Home opens a gap
     for it so the wheel never sits on top of the next-prayer card. */
  const [wheelOpen, setWheelOpen] = useState(false);
  const [carryoverReviewOpen, setCarryoverReviewOpen] = useState(false);
  /* The card opens by itself once a day, the first time the shortfall is on
     screen, and remembers whether he closed it: after that it stays one line
     until he taps it again. */
  const carryoverPendingNow = data.carryover.pending.length > 0;
  /* The card opens by itself on the first view of the day and remembers
     whether he closed it. Its state is read once, when the view mounts, so no
     effect has to set state after paint: the same day restores what he left,
     a new day starts open again. */
  const [carryoverOpen, setCarryoverOpen] = useState(() => {
    if (!carryoverPendingNow) return false;
    const saved = readCarryoverCard();
    return saved && saved.day === carryoverDayKey() ? saved.open : true;
  });
  /* Mirror that state into storage (an external system) whenever it changes,
     so a restart shows the card the same way. */
  useEffect(() => {
    if (!carryoverPendingNow) return;
    try {
      localStorage.setItem(
        "ward:v2:carryover-card:v1",
        JSON.stringify({ day: carryoverDayKey(), open: carryoverOpen }),
      );
    } catch {
      /* storage disabled: the card still toggles for this session */
    }
  }, [carryoverPendingNow, carryoverOpen]);
  const toggleCarryover = () => setCarryoverOpen((open) => !open);
  /* The ward is a RANGE (from → to), matching how it is written in the mushaf:
     "from page 1 to page 25". The count is derived, never typed, so the sheet
     cannot describe a range the reader will not actually open. */
  const [draftFrom, setDraftFrom] = useState(data.startPage);
  const [draftTo, setDraftTo] = useState(data.endPage);

  const wardTotal = Math.max(1, data.settings.totalPages || 604);
  const wardFrom = Math.min(wardTotal, Math.max(1, Math.round(draftFrom || data.startPage)));
  const wardTo = Math.min(wardTotal, Math.max(wardFrom, Math.round(draftTo || data.endPage)));
  const wardCount = wardTo - wardFrom + 1;

  /* Editing one end can no longer invert the range: pushing the start past the
     end moves the end with it instead of producing an unsaveable ward. */
  const setWardStart = (value: number) => {
    const next = Math.min(wardTotal, Math.max(1, Math.round(value)));
    setDraftFrom(next);
    if (next > wardTo) setDraftTo(next);
  };

  const applyWard = () => {
    data.setTodayWard(wardFrom, wardCount);
    const now = new Date().toISOString();
    const seed = defaultSession({
      source: "standalone",
      startPage: wardFrom,
      endPage: wardTo,
      totalPages: wardTo - wardFrom + 1,
      lastReadPage: wardFrom,
      highestPageReached: wardFrom,
      recordedPages: [],
      completedPages: 0,
      completed: false,
      readAgain: false,
      resumeDismissed: false,
      autoScrollEnabled: true,
      scrollSpeed: 0.15,
      sessionStartTime: now,
      updatedAt: now,
      sessionEndTime: null,
    });
    saveSession(seed);
    saveLastPage(wardFrom);
    setWardSheet(false);
  };

  /* Resolve an unfinished previous ward with one of the three explicit choices.
     "Continue" opens the oldest leftover as its own ward (its original date is
     preserved on the record); "add" raises today's target by the exact owed
     amount; "postpone" stores the debt safely with no target change. */
  const handleCarryover = (choice: CarryoverChoice) => {
    if (choice === "continue") {
      const first = data.carryover.pending[0] ?? data.carryover.postponed[0];
      if (!first) return;
      data.applyCarryover("continue", first.id);
      const nextPage = Math.min(first.endPage, first.startPage + first.pagesRead);
      if (nextPage <= first.endPage && first.remaining > 0) {
        data.setTodayWard(nextPage, first.remaining);
      }
      return;
    }
    data.applyCarryover(choice);
  };

  const override = data.settings.manualOverride;
  const hasOverride = override !== null && override.date === data.today;
  const planPages = data.settings.autoIncrease
    ? data.dailyPages
    : Math.max(1, data.settings.dailyPages);

  const handleOpenTadabbur = () => {
    quran.markAyahRead();
    onOpenTadabbur();
  };

  /* Prefer the reflection ayah chosen from the pages actually read in the
     completed ward; fall back to the hash-of-day ayah before any ward finishes. */
  const dailyRef = quran.reflectionAyah || quran.daily?.ref || "";
  const dailyResolved = quran.dailyReady && quran.daily ? quran.getAyah(dailyRef) : null;
  /* Only curated entries carry a reviewed reflection question. When the
     grounded ayah has no reviewed tafsir yet, the card simply omits the
     question instead of inventing one. */
  const dailyTafsir = TAFSIR.find((entry) => entry.ref === dailyRef) ?? null;
  const wardDay = quran.wardDay;

  const todayPercent = Math.max(0, Math.min(100, data.todayPercent));

  /* Streak milestone badge: shown inside the completion card once the streak
     crosses a celebrated threshold. */
  const milestoneKey =
    data.streak >= 100
      ? "home.milestone100"
      : data.streak >= 30
        ? "home.milestone30"
        : data.streak >= 7
          ? "home.milestone7"
          : null;

  /* Hijri-driven seasonal blocks, computed once per mount. */
  const hijriNow = useMemo(() => todayHijri(), []);
  const eidAway = useMemo(
    () => upcomingOccasions(new Date(), 10).find((h) => h.occasion.id === "eid-fitr")?.daysAway ?? null,
    [],
  );

  /* Arabic counts read differently for one, for two, for a few and for many.
     The sentence picks its own wording instead of printing a bare numeral
     followed by the singular noun. */
  const carryoverCount = data.carryover.pending.length;
  const carryoverFromKey =
    carryoverCount === 1
      ? "home.carryoverFromOne"
      : carryoverCount === 2
        ? "home.carryoverFromTwo"
        : carryoverCount <= 10
          ? "home.carryoverFromFew"
          : "home.carryoverFromMany";

  /* The streak and the statistics entry used to sit in the header as two
     chips competing with the page title. They are one quiet line at the foot
     of the ward card now: the streak reads as text, and statistics stays a
     button with a full 48px tap area. */
  const quietMeta = (
    <div className="flex items-center justify-between gap-2 border-t border-line text-[11px] font-bold text-ink/78">
      <span className="flex items-center gap-1.5 py-3">
        <IconFlame size={13} className="text-primary" />
        {t("home.readStreakLabel")} · {numStr(data.streak)}
        {data.shieldsLeft > 0 && (
          <span className="ms-1 flex items-center gap-0.5 text-[10px]">
            <IconShield size={11} />
            {numStr(data.shieldsLeft)}
          </span>
        )}
      </span>
      <button
        type="button"
        onClick={() => onOpen("stats")}
        className="-me-2 flex min-h-12 items-center gap-1.5 px-2 transition active:scale-95"
      >
        <IconStats size={14} />
        {t("home.progress")}
      </button>
    </div>
  );

  return (
    /* Home keeps its own deep-green canvas in both themes (the direction picked
       for this screen). Decorative layers sit behind the content, never take a
       tap, and the token overrides live in .wardi-home so every existing
       bg-surface / text-ink / border-line below resolves to the dark set. */
    <div className="wardi-home relative min-h-dvh w-full">
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="wardi-canvas-pattern absolute inset-0" />
        <div className="wardi-canvas-pattern-fine absolute inset-0" />
        <div className="wardi-canvas-glow absolute -start-24 top-56 h-72 w-72 rounded-full" />
        <div className="wardi-canvas-rose" />
      </div>

      {/* Colour switch: tap opens the wheel, a long press spins it live. It
          lives above the screen content (not inside the animated header) so
          the wheel is never hidden behind the cards under it. */}
      <div className="absolute left-10 top-5 z-50">
        <PaletteSwitcher
          night={data.settings.theme === "dark"}
          onTheme={(theme) => data.updateSetting("theme", theme)}
          onOpenChange={setWheelOpen}
        />
      </div>

      <div className="relative mx-auto w-full max-w-lg px-5 pb-32">
      {/* HEADER */}
      <header className="animate-rise-in flex items-start justify-between pb-4 pt-7">
        <div>
          <div className="flex items-center gap-1 text-[11px] text-ink/78">
            <IconSparkle size={12} className="text-primary" />
            {t("home.welcome")}
          </div>
          <h1 className="mt-0.5 text-[27px] font-black tracking-tight text-ink">{t("nav.home")}</h1>
          <span aria-hidden className="wardi-rule-gold mt-2" />
        </div>
      </header>

      {/* The gap the open colour wheel occupies. Animated so the card slides
         down out from under it instead of jumping. */}
      <div
        aria-hidden
        className="transition-[height] duration-200 ease-out"
        style={{ height: wheelOpen ? 62 : 0 }}
      />

      {/* PRAYER BAR — the live next-prayer countdown and the in-app adhan /
         iqama banners. Mounted here so those alerts have somewhere to render:
         the provider produced them, but nothing displayed them. Renders nothing
         when prayer times are switched off. */}
      <PrayerBar />

      {/* BEDTIME NUDGE — appears after the late-reminder time only while
          today's ward is still open, once a day, and goes away for good the
          moment he dismisses it or finishes the ward. */}
      {bedtime && (
        <section
          aria-label={t("bedtime.title")}
          className="wardi-glass animate-fade-up mt-3 rounded-[22px] border-gold/30 p-4"
        >
          <div className="flex items-start gap-3">
            <span className="icon-well flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gold-soft text-gold-strong">
              <IconMoonStar size={19} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-black leading-tight text-ink">
                {t("bedtime.title")}
              </p>
              <p className="mt-0.5 text-[11.5px] font-bold text-muted">
                {t("bedtime.body", { n: numStr(data.remainingPages) })}
              </p>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpen("mushaf", "ward")}
              className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-primary text-[12.5px] font-black text-white transition active:scale-[0.98]"
            >
              <IconRead size={15} />
              {t("bedtime.read")}
            </button>
            <button
              type="button"
              onClick={() => {
                dismissBedtime();
                setBedtimeTick((v) => v + 1);
              }}
              className="flex h-10 items-center justify-center rounded-2xl border border-line-2 px-3 text-[12px] font-black text-ink/70 transition active:scale-95"
            >
              {t("bedtime.dismiss")}
            </button>
          </div>
        </section>
      )}

      {/* CARRYOVER ALERT — an unfinished previous ward is the only thing on
          this screen that is already late. It sits at the very top, above the
          ward itself, in its own alert treatment, and it keeps coming back
          every day until the user makes an explicit choice. Nothing is merged,
          deleted or double-counted before that choice. Once the user has
          postponed or handled it, the same block stays as one quiet line so it
          is still visible every day, without shouting. */}
      {data.carryover.all.length > 0 &&
        (data.carryover.pending.length > 0 ? (
          <section
            aria-label={t("home.carryoverTitle")}
            className="animate-fade-up wardi-glass relative mt-3 overflow-hidden rounded-[24px] border-gold/25 px-4 pb-1 pt-1"
          >
            <span aria-hidden className="absolute inset-y-3 start-0 w-[3px] rounded-full bg-gold" />

            {/* One line when closed, and the line always carries the number, so
                the shortfall is readable without opening anything. */}
            <button
              type="button"
              onClick={toggleCarryover}
              aria-expanded={carryoverOpen}
              aria-controls="carryover-body"
              className="flex min-h-12 w-full items-center gap-2 text-start"
            >
              <IconAlert size={14} className="shrink-0 text-primary" />
              <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-1.5">
                <span
                  className={`font-black leading-tight text-ink transition-[font-size] duration-300 ${
                    carryoverOpen ? "text-[21px]" : "text-[13px]"
                  }`}
                >
                  {t("home.carryoverRemaining", { n: data.carryover.pendingRemaining })}
                </span>
                <span className="text-[11.5px] font-bold text-ink/80">
                  · {t(carryoverFromKey, { n: carryoverCount })}
                </span>
              </span>
              <IconChevronDown
                size={18}
                className={`shrink-0 text-primary transition-transform duration-300 ${
                  carryoverOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            <div
              id="carryover-body"
              aria-hidden={!carryoverOpen}
              className={`grid transition-[grid-template-rows,opacity,visibility] duration-300 ease-out ${
                carryoverOpen ? "visible grid-rows-[1fr] opacity-100" : "invisible grid-rows-[0fr] opacity-0"
              }`}
            >
              <div className="min-h-0 overflow-hidden">
                <ul className="space-y-1 pb-1">
                  {data.carryover.pending.slice(0, 3).map((w) => (
                    <li
                      key={w.id}
                      className="flex items-start gap-2 text-[11px] leading-relaxed text-ink/78"
                    >
                      <span aria-hidden className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-ink/35" />
                      {t("home.carryoverDay", {
                        date: formatLocaleDate(locale, w.date),
                        read: w.pagesRead,
                        planned: w.plannedPages,
                        remaining: w.remaining,
                      })}
                    </li>
                  ))}
                  {data.carryover.pending.length > 3 && (
                    <li className="ps-3 text-[11px] text-ink/68">
                      +{data.carryover.pending.length - 3}
                    </li>
                  )}
                </ul>

                {/* The choices: one clear action, two quiet rows. Nothing here
                    is shaped like a modal button. */}
                <div className="pb-1 pt-1">
                  <button
                    type="button"
                    onClick={() => handleCarryover("continue")}
                    className="felt-fill flex min-h-12 w-full flex-col justify-center rounded-2xl bg-primary px-4 py-2 text-start transition active:scale-[0.98]"
                  >
                    <span className="block text-[13px] font-black text-white">
                      {t("home.carryoverContinue")}
                    </span>
                    <span className="mt-0.5 block text-[10.5px] font-bold leading-snug text-white/75">
                      {t("home.carryoverContinueHint")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCarryover("add")}
                    className="mt-1 flex min-h-12 w-full flex-col justify-center border-t border-line px-1 py-2 text-start transition active:opacity-70"
                  >
                    <span className="block text-[12.5px] font-black text-ink/90">
                      {t("home.carryoverAdd")}
                    </span>
                    <span className="mt-0.5 block text-[10.5px] leading-snug text-ink/72">
                      {t("home.carryoverAddHint", {
                        base: data.dailyPages,
                        extra: data.carryover.pendingRemaining,
                        total: data.dailyPages + data.carryover.pendingRemaining,
                      })}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCarryover("postpone")}
                    className="flex min-h-12 w-full flex-col justify-center border-t border-line px-1 py-2 text-start transition active:opacity-70"
                  >
                    <span className="block text-[12.5px] font-black text-ink/90">
                      {t("home.carryoverPostpone")}
                    </span>
                    <span className="mt-0.5 block text-[10.5px] leading-snug text-ink/72">
                      {t("home.carryoverPostponeHint")}
                    </span>
                  </button>
                </div>

                <p className="border-t border-line py-2.5 text-[10.5px] leading-relaxed text-ink/68">
                  {t("home.carryoverCharity")}
                </p>

            {(data.carryover.postponed.length > 0 || data.carryover.resolved.length > 0) && (
              <div className="mt-3 border-t border-line pt-1">
                <button
                  type="button"
                  onClick={() => setCarryoverReviewOpen((v) => !v)}
                  className="flex min-h-12 w-full items-center justify-between text-[10px] font-black text-ink/78"
                >
                  <span>{t("home.carryoverReview")}</span>
                  <IconChevronDown
                    size={14}
                    className={`transition ${carryoverReviewOpen ? "rotate-180" : ""}`}
                  />
                </button>
                {carryoverReviewOpen && (
                  <div className="mt-1 space-y-1 pb-1">
                    {[...data.carryover.postponed, ...data.carryover.resolved].map((w) => (
                      <div
                        key={w.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-ink/5 px-2 py-1.5 text-[10px]"
                      >
                        <span className="min-w-0 flex-1 truncate text-ink/78">
                          {formatLocaleDate(locale, w.date)} — {w.remaining}
                        </span>
                        <span className="shrink-0 rounded-full bg-ink/10 px-2 py-0.5 font-bold text-ink/75">
                          {w.decision === "postpone"
                            ? t("home.carryoverPostponedTag")
                            : t("home.carryoverResolvedTag")}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            </div>
            </div>
          </section>
        ) : (
          <div className="animate-fade-up wardi-glass mt-3 rounded-[20px] border-line-2">
            <button
              type="button"
              onClick={() => setCarryoverReviewOpen((v) => !v)}
              className="flex min-h-12 w-full items-center gap-2.5 px-4 text-start"
            >
              <IconAlert size={16} className="shrink-0 text-ink/72" />
              <span className="min-w-0 flex-1 truncate text-[11px] font-black text-ink/75">
                {t("home.carryoverTitle")}
              </span>
              <span className="shrink-0 text-[10px] font-bold text-ink/72">
                {t("home.carryoverReview")}
              </span>
              <IconChevronDown
                size={14}
                className={`shrink-0 text-ink/72 transition ${carryoverReviewOpen ? "rotate-180" : ""}`}
              />
            </button>
            {carryoverReviewOpen && (
              <div className="space-y-1 px-4 pb-3">
                {[...data.carryover.postponed, ...data.carryover.resolved].map((w) => (
                  <div
                    key={w.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-ink/5 px-2 py-1.5 text-[10px]"
                  >
                    <span className="min-w-0 flex-1 truncate text-ink/78">
                      {formatLocaleDate(locale, w.date)} — {w.remaining}
                    </span>
                    <span className="shrink-0 rounded-full bg-ink/10 px-2 py-0.5 font-bold text-ink/75">
                      {w.decision === "postpone"
                        ? t("home.carryoverPostponedTag")
                        : t("home.carryoverResolvedTag")}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}

      {/* THE PLAN — one quiet row. The ward card below is the hero, so this
          does not repeat its "read now" action; it opens the plan and khatma. */}
      <button
        type="button"
        onClick={() => onOpen("plan")}
        className="mt-4 flex w-full items-center gap-3 rounded-[22px] border border-primary/15 bg-primary-soft/70 p-3.5 text-start transition active:scale-[0.98]"
      >
        <span className="icon-well flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-ink">
          <IconCalendar size={19} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-black text-primary-ink">{t("home.actPlan")}</span>
          <span className="mt-0.5 block truncate text-[11px] font-bold text-muted">
            {t("home.actPlanSub")}
          </span>
        </span>
        <span className="shrink-0 text-muted">
          <IconChevronLeft size={16} />
        </span>
      </button>

      {/* HERO */}
      <section className="wardi-hero animate-rise-in relative overflow-hidden rounded-[30px] p-5 text-ink">
        <div aria-hidden className="wardi-hero-pattern" />
        <div className="pointer-events-none absolute -end-20 -top-24 h-56 w-56 animate-hero-drift rounded-full bg-primary/15 blur-3xl" />

        <div className="relative flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <p className="text-[11px] font-bold text-ink/80">{t("home.ward")}</p>
            <button
              type="button"
              onClick={() => setWardSheet(true)}
              aria-label={t("home.editWard")}
              className="relative flex h-6 w-6 items-center justify-center rounded-full bg-ink/10 text-ink/75 transition before:absolute before:-inset-3 before:content-[''] active:scale-95"
            >
              <IconSliders size={11} />
            </button>
          </div>
          <span className="rounded-full border border-line-2 bg-ink/10 px-3 py-1 text-[10px] font-black">
            {t("stats.khatmaN", { n: numStr(data.settings.khatmaNumber) })}
          </span>
        </div>

        <div className="relative mt-4 flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] text-ink/78">{t("mushaf.wardFrom")}</p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-[40px] font-black leading-none">{numStr(data.startPage)}</span>
              <span aria-hidden className="text-[15px] leading-none text-primary">←</span>
              <span className="text-[40px] font-black leading-none text-ink/80">{numStr(data.endPage)}</span>
            </div>
          </div>
<div className="ring-inset">
                      <ProgressRing
            percent={todayPercent}
            animated
            showDot
            size={106}
            stroke={8}
            track="color-mix(in oklab, var(--ink) 14%, transparent)"
            bar="var(--gold)"
            className="shrink-0"
            label={<span className="text-lg font-black text-ink">{todayPercent}%</span>}
          />
          </div>
        </div>

        {/* One bar and one sentence. The 25-step dot strip answered a
            question nobody asks first: how much is left, in words, is enough. */}
        <div className="relative mt-5">
          <div className="track-inset h-2 overflow-hidden rounded-full bg-ink/15">
            <div
              className="progress-animated-bar bar-raised h-full rounded-full bg-primary"
              style={{ width: `${todayPercent}%` }}
            />
          </div>
          <p className="mt-2 text-[11px] font-bold text-ink/80">
            {t("home.remainingToday", { n: data.remainingPages })}
          </p>
        </div>

        <div className="relative mt-5 space-y-2">
          {data.isDone ? (
            <>
              <div className="animate-scale-in-soft flex items-center gap-3 rounded-2xl border border-line-2 bg-ink/10 p-3.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-white">
                  <IconCheck size={20} strokeWidth={3} />
                </div>
                <div>
                  <p className="text-sm font-black">{t("home.doneMsg")}</p>
                  <p className="text-[11px] text-ink/75">
                    {t("home.tomorrow", {
                      from: data.tomorrowStart,
                      to: data.tomorrowEnd,
                      n: data.tomorrowPages,
                    })}
                  </p>
                  {milestoneKey && (
                    <p className="animate-check-pop mt-1.5 inline-flex items-center gap-1 rounded-full bg-gold/30 px-2.5 py-1 text-[10px] font-black text-ink">
                      <IconFlame size={11} />
                      {t(milestoneKey)}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpen("mushaf", "ward")}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-line-2 bg-ink/10 text-sm font-black transition active:scale-[0.98]"
              >
                <IconRead size={17} />
                {t("home.reviewToday")}
              </button>
            </>
          ) : (
            <>
              {/* Read now opens the FULL mushaf; the ward button opens
                  ONLY today's ward pages (e.g. 25/30 pages). */}
              <button
                type="button"
                onClick={() => onOpen("mushaf", "quran")}
                className="btn-paper relative flex h-14 w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-primary text-base font-black text-white active:scale-[0.99]"
              >
                
                <IconRead size={20} />
                {t("home.readNow")}
              </button>
              {/* Today's ward pages are still one tap away, but as a quiet
                  text link: one primary action, one alternative, nothing
                  competing with the button above it. */}
              <button
                type="button"
                onClick={() => onOpen("mushaf", "ward")}
                className="mx-auto flex min-h-12 items-center justify-center gap-1.5 px-3 text-[11px] font-bold text-ink/75 underline decoration-line-2 underline-offset-4 transition active:scale-95"
              >
                <IconWardBook size={13} />
                {t("home.wardBtn")}
              </button>
            </>
          )}
          {quietMeta}
        </div>
      </section>

      {/* RAMADAN BANNER — seasonal, renders only inside Hijri month 9. */}
      {isRamadan(hijriNow) && (
        <section className="animate-rise-in mt-4 overflow-hidden rounded-[26px] bg-gradient-to-l from-[#0e2b21] to-[#1e5240] p-4 text-ink shadow-md">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary text-white">
              <IconMoonStar size={20} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-black">{t("home.ramadanTitle")}</p>
              <p className="mt-0.5 text-[11px] text-ink/75">{t("home.ramadanSub")}</p>
            </div>
          </div>
          {isLastTenNights(hijriNow) && (
            <p className="mt-2.5 rounded-2xl bg-ink/10 px-3 py-2 text-center text-[11px] font-black text-primary">
              {t("home.ramadanLastTen")}
            </p>
          )}
          {eidAway !== null && (
            <p className="mt-2 text-center text-[11px] font-bold text-ink/75">
              {eidAway === 0 ? t("home.ramadanEidToday") : t("home.ramadanEidIn", { n: eidAway })}
            </p>
          )}
        </section>
      )}


      {/* AYAH OF THE DAY — part of the ward. When the Quran text is missing
          the card would just vanish, so the reason is stated instead. */}
      {quran.datasetStatus !== "verified" && <DatasetNotice quran={quran} />}
      {wardDay && dailyResolved && (
        <section className="animate-rise-in mt-4">
          <div className="mb-2 flex items-center justify-between px-1">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-muted">
              <IconSparkle size={12} className="text-gold-strong" />
              {t("library.dailyVerse")}
            </div>
            <WardSteps wardDay={wardDay} />
          </div>

          <div className="relative overflow-hidden rounded-[26px] border border-line bg-surface p-5 shadow-[0_26px_54px_-32px_rgba(0,0,0,0.85)]">
            <div aria-hidden className="wardi-card-pattern" />
            <div className="text-center">
              <div className="mb-3 flex justify-center">
                {/* Badge number is the ayah, matching the verseOf caption
                    below the verse — the chapter's total verse count here
                    read as the wrong ayah number (Ar-Rum showed 60 next to
                    ayah 21's text). */}
                <SurahBadge name={dailyResolved.chapter.name} count={dailyResolved.verse.number} />
              </div>
              <VerseText text={dailyResolved.verse.text} className="text-xl leading-[2.3] sm:text-2xl" />
              <p className="mt-3 text-[11px] font-bold text-muted">
                {t("tadabbur.verseOf", {
                  name: dailyResolved.chapter.name,
                  number: dailyResolved.verse.number,
                })}
              </p>
              {dailyTafsir?.reflection && (
                <p className="mx-auto mt-3 max-w-[36ch] text-xs font-bold leading-7 text-primary-ink">
                  {dailyTafsir.reflection}
                </p>
              )}
            </div>

            {wardDay.deferred && !wardDay.tadabburDone && (
              <div className="mt-4 animate-fade-up rounded-2xl border border-gold/40 bg-gold-soft/50 px-3 py-2 text-center text-[10px] font-bold text-gold-strong">
                {t("tadabbur.deferred")}
              </div>
            )}

            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleOpenTadabbur}
                className={`flex h-12 items-center justify-center gap-1.5 rounded-2xl text-xs font-black transition active:scale-95 ${
                  wardDay.tadabburDone
                    ? "bg-gold-soft text-gold-strong"
                    : "bg-primary text-ink shadow-md"
                }`}
              >
                {wardDay.tadabburDone ? (
                  <>
                    <IconCheck size={16} strokeWidth={3} />
                    {t("home.reflectAgain")}
                  </>
                ) : (
                  <>
                    <IconSparkle size={15} />
                    {t("tadabbur.reflectCta")}
                  </>
                )}
              </button>
              {!wardDay.tadabburDone && (
                <button
                  type="button"
                  onClick={quran.deferTadabbur}
                  className="flex h-12 items-center justify-center gap-1.5 rounded-2xl border border-line bg-surface-2 text-xs font-bold text-ink transition active:scale-95"
                >
                  <IconClock size={15} />
                  {t("tadabbur.defer")}
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => dailyRef && onOpenAyah(dailyRef)}
              className="mt-2 flex min-h-12 w-full items-center justify-center gap-1.5 rounded-2xl bg-surface-2 text-[11px] font-bold text-ink ring-1 ring-line transition active:scale-95"
            >
              <IconRead size={15} />
              {t("tadabbur.fullTafsir")}
            </button>
          </div>
        </section>
      )}

      {/* EVERYTHING ELSE — one quiet row opens the rest. */}
      <button
        type="button"
        onClick={() => setMoreOpen((v) => !v)}
        aria-expanded={moreOpen}
        className="mt-4 flex w-full items-center justify-between rounded-2xl px-1 py-2 text-start transition active:scale-[0.99]"
      >
        <span className="text-[11px] font-black text-muted">{t("home.more")}</span>
        <IconChevronDown
          size={16}
          className={"text-muted transition-transform duration-200 " + (moreOpen ? "rotate-180" : "")}
        />
      </button>
      {moreOpen && (
        <div className="animate-fade-up">
      {/* TODAY — tomorrow plan + streak */}
      <div className="mt-4 grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => onOpen("plan")}
          className="wardi-glass flex flex-col items-start gap-2.5 rounded-[20px] p-4 text-start transition active:scale-[0.97]"
        >
          <span className="icon-well flex h-10 w-10 items-center justify-center rounded-2xl bg-gold-soft text-gold-strong">
            <IconCalendar size={19} />
          </span>
          <span>
            <span className="block text-[11px] text-muted">{t("home.nextTomorrow")}</span>
            <span className="block text-lg font-black">
              {data.tomorrowStart} ← {data.tomorrowEnd}
            </span>
            <span className="mt-0.5 block text-[10px] font-bold text-muted">
              {t("home.tomorrowPlan", { n: data.tomorrowPages })}
            </span>
            {data.increaseInfo && data.increaseInfo.daysLeft === 0 && (
              <span className="mt-1.5 block">
                <Chip>{t("home.increasesToday")}</Chip>
              </span>
            )}
          </span>
          {data.settings.autoIncrease && data.increaseInfo && data.increaseInfo.daysLeft > 0 && (
            <span className="text-[10px] text-muted">
              {t("home.nextIncreaseLine", {
                date: formatLocaleDate(locale, data.increaseInfo.date),
                n: data.increaseInfo.nextPages,
              })}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onOpen("plan")}
          className="wardi-glass flex flex-col items-start justify-center gap-3 rounded-[20px] p-4 text-start transition active:scale-[0.97]"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-orange-100 text-orange-500 dark:bg-orange-500/15">
            <IconFlame size={20} />
          </span>
          <span>
            <span className="block text-[10px] font-bold text-muted">
              {t("home.readStreakLabel")}
            </span>
            <span className="block text-lg font-black">
              {numStr(data.streak)}
              <span className="ms-1 text-[11px] font-bold text-muted">{t("home.dayStreak")}</span>
            </span>
            <span className="mt-0.5 block text-[10px] font-bold text-muted">
              {t("home.bestStreak", { n: data.bestStreak })} ·{" "}
              {data.todayReading ? (
                <span className="text-success">{t("home.doneTodayShort")}</span>
              ) : (
                t("home.leftToday")
              )}
            </span>
          </span>
        </button>
      </div>

      {/* MEMORISATION — the other half of the daily work: what to memorise,
          and what is due for review today. */}
      <button
        type="button"
        onClick={() => onOpen("hifz")}
        className="wardi-glass mt-3 flex w-full items-center gap-3 rounded-[20px] p-3.5 text-start transition active:scale-[0.98]"
      >
        <span className="icon-well flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gold-soft text-gold-strong">
          <IconHifz size={19} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-black">{t("hifz.homeTitle")}</span>
          <span className="mt-0.5 block truncate text-[11px] font-bold text-muted">
            {hifz.portion
              ? t("hifz.homeToday", { portion: hifz.portion })
              : hifz.done
                ? t("hifz.homeDone")
                : t("hifz.none")}
          </span>
          {hifz.reviews > 0 && (
            <span className="mt-0.5 block truncate text-[10.5px] font-black text-primary-ink">
              {t("hifz.reviewFirst", { n: numStr(hifz.reviews) })}
            </span>
          )}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          {hifz.reviews > 0 && (
            <span className="rounded-full bg-primary-soft px-2.5 py-1 text-[10px] font-black text-primary-ink">
              {t("hifz.homeReview", { n: numStr(hifz.reviews) })}
            </span>
          )}
          {/* The streak is the honest measure of a memorisation plan: it counts
              days that actually had work, not days that passed. */}
          <span className="flex items-center gap-1 rounded-full bg-gold-soft px-2.5 py-1 text-[10px] font-black text-gold-strong">
            <IconFlame size={11} />
            {hifz.streak > 0
              ? t("hifz.streak", { n: numStr(hifz.streak) })
              : t("hifz.streakStart")}
          </span>
        </span>
      </button>

      {/* KHATMA PROGRESS */}
      <button
        type="button"
        onClick={() => onOpen("stats")}
        className="wardi-glass mt-3 flex w-full items-center gap-3 rounded-[20px] p-3.5 text-start transition active:scale-[0.98]"
      >
        <ProgressRing
          percent={data.khatmaPercent}
          size={46}
          stroke={5}
          label={
            <span className="text-[10px] font-black text-primary-ink">{numStr(data.khatmaPercent)}%</span>
          }
        />
        <span className="flex-1">
          <span className="block text-xs font-black">
            {t("home.khatmaProgress", { n: numStr(data.settings.khatmaNumber) })}
          </span>
          <span className="mt-0.5 block text-[10px] font-bold text-muted">
            {t("home.khatmaSub")}
          </span>
        </span>
        <IconChevronLeft size={18} className="text-gold-strong" />
      </button>

        </div>
      )}

      {/* MANUAL OVERRIDE BANNER */}
      {hasOverride && (
        <div className="mt-3 flex animate-fade-up items-center gap-3 rounded-2xl border border-gold/40 bg-gold-soft p-3">
          <IconSliders size={18} className="shrink-0 text-gold-strong" />
          <div className="flex-1 text-[11px] font-bold">
            {t("home.overrideTo", { n: override?.pages })}
            <span className="mt-0.5 block font-normal text-muted">
              {t("home.overrideBack", { n: planPages })}
            </span>
          </div>
          <button
            type="button"
            onClick={data.clearManualOverride}
            className="rounded-full bg-surface px-3 py-1.5 text-[10px] font-bold text-primary-ink shadow-sm"
          >
            {t("ui.cancel")}
          </button>
        </div>
      )}

      {/* WARD SHEET — pick the daily ward as a range (from → to). The size is
          derived, and the same block advances automatically every day. */}
      <Sheet open={wardSheet} onClose={() => setWardSheet(false)} title={t("home.ward")}>
        <div className="mb-3 rounded-2xl bg-surface-2 p-3 leading-relaxed text-[11px] text-muted">
          {t("home.wardExplain", {
            from: wardFrom,
            to: wardTo,
            count: wardCount,
          })}
        </div>
        <NumberField
          label={t("mushaf.wardFrom")}
          value={wardFrom}
          onChange={setWardStart}
          min={1}
          max={wardTotal}
        />
        <NumberField
          label={t("home.wardTo")}
          value={wardTo}
          onChange={setDraftTo}
          min={1}
          max={wardTotal}
        />
        <p className="mt-1 text-center text-[11px] font-bold text-muted">
          {t("home.pageCount")}: {wardCount}
        </p>
        <p className="mt-2 text-center text-[10px] leading-relaxed text-muted">
          {t("home.wardAuto")}
        </p>
        <button
          type="button"
          onClick={applyWard}
          className="mt-4 h-12 w-full rounded-2xl bg-primary text-sm font-black text-ink transition active:scale-[0.98]"
        >
          {t("home.saveWard")}
        </button>
        {!data.isDone && (
          <button
            type="button"
            onClick={() => {
              const closedKhatma = data.endPage >= data.settings.totalPages;
              data.completeToday();
              if (closedKhatma) celebrateKhatma();
              else celebrateWard();
              setWardSheet(false);
            }}
            className="felt-fill mt-2 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary text-sm font-black text-white shadow-lg transition active:scale-[0.98]"
          >
            <IconCheck size={18} strokeWidth={3} />
            {t("home.finishToday")}
          </button>
        )}
      </Sheet>
    </div>
    </div>
  );
}

function WardSteps({ wardDay }: { wardDay: WardDay }) {
  const { t } = useLocale();
  const steps = [
    { label: t("home.stepRead"), done: wardDay.read },
    { label: t("home.stepReflect"), done: wardDay.tadabburDone },
  ];
  return (
    <div className="flex items-center gap-1">
      {steps.map((step, i) => (
        <div key={step.label} className="flex items-center gap-1">
          {i > 0 && (
            <span className={`h-px w-2.5 ${steps[i - 1].done && step.done ? "bg-success" : "bg-line"}`} />
          )}
          <span
            className={`flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-bold ${
              step.done ? "bg-success/15 text-success" : "bg-surface-2 text-muted"
            }`}
          >
            {step.done && <IconCheck size={9} strokeWidth={3} />}
            {step.label}
          </span>
        </div>
      ))}
    </div>
  );
}