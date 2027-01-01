"use client";

import {
  Activity,
  BookHeart,
  CalendarCheck2,
  Check,
  Flame,
  Gift,
  History,
  Plus,
  RotateCcw,
  Share2,
  Sparkles,
  Trophy,
  ChevronDown,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { loadDedications, saveDedication, type DedicationMap } from "@/lib/dedications";
import { loadTadabburSessions } from "@/lib/storage";
import { ProgressRing } from "@/components/ProgressRing";
import { Card } from "@/components/ui";
import { PlanSettings } from "@/components/PlanSettings";
import { addDays, parseKey } from "@/lib/dates";
import { formatLocaleShort, getWeekdayShort, useLocale } from "@/lib/locale";
import { shareWeekCard } from "@/lib/shareCard";
import type { WardData } from "@/hooks/useWardData";

/**
 * One progress home: the current khatma (ring, map, finished list), the week
 * numbers and chart, and the reading log. It replaces the old History,
 * Khatma and Stats screens, which duplicated each other's numbers.
 */
export function ProgressView({ data }: { data: WardData }) {
  const [planOpen, setPlanOpen] = useState(false);
  const { t, locale } = useLocale();
  /* Tadabbur sessions live beside the journal rather than in WardData, so this
     reads them on mount the same way the reflection card reads the journal. */
  const [tadabburSessions, setTadabburSessions] = useState(0);
  /* eslint-disable react-hooks/set-state-in-effect -- hydration-safe one-time load from localStorage */
  useEffect(() => {
    setTadabburSessions(loadTadabburSessions().count);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  /* Finished khatmas, from the log. */
  const finished = new Map<number, { date: string; pages: number }>();
  for (const reading of data.history) {
    if (reading.completed && reading.endPage >= data.settings.totalPages) {
      if (!finished.has(reading.khatma)) {
        finished.set(reading.khatma, { date: reading.date, pages: reading.pages });
      }
    }
  }
  const completedList = [...finished.entries()].sort((a, b) => a[0] - b[0]);
  const khatmaRemaining = data.settings.totalPages - data.startPage + 1;

  const total = Math.max(1, data.settings.totalPages);
  const covered = useMemo(() => {
    const set = new Set<number>();
    for (const r of data.history) {
      if (r.khatma !== data.settings.khatmaNumber) continue;
      const from = Math.max(1, Math.min(r.startPage, r.endPage));
      const to = Math.min(total, Math.max(r.startPage, r.endPage));
      for (let p = from; p <= to; p += 1) set.add(p);
    }
    return set;
  }, [data.history, data.settings.khatmaNumber, total]);
  const wardFrom = Math.max(1, data.startPage);
  const wardTo = Math.min(total, data.endPage);

  const [dedications, setDedications] = useState<DedicationMap>(() => loadDedications());
  const [gifting, setGifting] = useState<number | null>(null);
  const [giftName, setGiftName] = useState("");

  const avg = data.totalDays > 0 ? Math.round(data.totalRead / data.totalDays) : 0;
  const monthStart = addDays(data.today, -29);
  const monthDone = data.history.filter(
    (item) => item.completed && item.date >= monthStart && item.date <= data.today
  );
  const monthRead = monthDone.reduce((sum, item) => sum + item.pages, 0);
  const monthDays = new Set(monthDone.map((item) => item.date)).size;

  const bars = Array.from({ length: 7 }, (_, i) => {
    const key = addDays(data.today, -(6 - i));
    const pages = data.history
      .filter((item) => item.completed && item.date === key)
      .reduce((sum, item) => sum + item.pages, 0);
    return { key, pages };
  });
  const maxBar = Math.max(1, ...bars.map((b) => b.pages));
  const weekPages = bars.reduce((sum, b) => sum + b.pages, 0);

  /* The 30-day strip: one cell per day from the same history the month
     numbers are summed from, so the reading rhythm is visible instead of a
     single total. Oldest day first; in an RTL row that reads right to left. */
  const activity = Array.from({ length: 30 }, (_, i) => {
    const key = addDays(data.today, -(29 - i));
    const pages = data.history
      .filter((item) => item.completed && item.date === key)
      .reduce((sum, item) => sum + item.pages, 0);
    return { key, pages };
  });
  const activeDays = activity.filter((day) => day.pages > 0).length;
  const busiestDay = Math.max(1, ...activity.map((day) => day.pages));
  /* What is left at the planned pace, in days; the khatma card turns it into
     a date so the plan has an end instead of only a count. */
  const paceDays =
    data.settings.dailyPages > 0 ? Math.ceil(khatmaRemaining / data.settings.dailyPages) : 0;

  const shareAsText = async () => {
    const text = t("stats.weekShareText", { n: weekPages, app: t("app.name") });
    if (navigator.share) {
      try {
        await navigator.share({ text });
        return;
      } catch {
        // fall through to copy
      }
    }
    await navigator.clipboard.writeText(text);
  };

  const handleShareWeek = async () => {
    await shareWeekCard(
      {
        rows: [
          { label: t("stats.totalPages"), value: String(data.totalRead) },
          { label: t("stats.totalDays"), value: String(data.totalDays) },
          { label: t("stats.currentStreak"), value: String(data.streak) },
          { label: t("week.pages"), value: String(weekPages) },
        ],
        headline: t("stats.weekReport"),
        subline: t("stats.last7"),
        appName: t("app.name"),
        rtl: locale === "ar",
        theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
      },
      shareAsText
    );
  };

  return (
    <div className="mx-auto min-h-dvh w-full max-w-lg px-5 pb-32 pt-6">
      <h2 className="text-2xl font-black">{t("progress.title")}</h2>
      <p className="mt-1 text-[11px] text-muted">
        {completedList.length > 0
          ? t("khatma.doneCount", { n: completedList.length })
          : t("khatma.startFirst")}
      </p>

      {/* CURRENT KHATMA */}
      {/* The plan and the khatma are one screen: the plan that decides the
          daily pages sits right above the progress it produces. */}
      <section className="mt-4 rounded-[26px] border border-line bg-surface p-4">
        <button
          type="button"
          onClick={() => setPlanOpen((v) => !v)}
          aria-expanded={planOpen}
          className="flex w-full items-center gap-2 text-start"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-black text-ink">{t("progress.planTitle")}</span>
            <span className="mt-0.5 block truncate text-[11px] font-bold text-muted">
              {t("progress.planSub", { n: data.settings.dailyPages, k: data.settings.khatmaNumber })}
            </span>
          </span>
          <ChevronDown
            size={17}
            className={`shrink-0 text-muted transition-transform ${planOpen ? "rotate-180" : ""}`}
          />
        </button>
        {planOpen && (
          <div className="mt-3 animate-fade-up">
            <PlanSettings data={data} />
          </div>
        )}
      </section>

      <section className="relative mt-4 overflow-hidden rounded-[28px] bg-primary p-6 text-white shadow-xl">
        <div className="pointer-events-none absolute -end-14 -top-14 h-44 w-44 rounded-full bg-gold/20 blur-3xl" />
        <div className="relative flex items-center gap-5">
          <ProgressRing
            percent={data.khatmaPercent}
            size={104}
            stroke={8}
            track="rgba(255,255,255,0.15)"
            bar="var(--gold)"
            className="shrink-0"
            label={
              <span className="text-xl font-black text-white">{data.khatmaPercent}%</span>
            }
          />
          <div>
            <p className="text-[11px] text-white/60">{t("khatma.current")}</p>
            <p className="text-3xl font-black">
              {t("khatma.currentN", { n: data.settings.khatmaNumber })}
            </p>
            <p className="mt-1 text-[11px] text-white/70">
              {t("khatma.pageOf", { from: data.startPage, to: data.settings.totalPages })}
            </p>
            <p className="mt-0.5 text-[11px] text-gold">
              {t("khatma.remaining", { n: khatmaRemaining })}
            </p>
            {paceDays > 0 && (
              <p className="mt-1 text-[10px] font-bold text-white/55">
                {t("khatma.expectedFinish", {
                  date: formatLocaleShort(locale, addDays(data.today, paceDays)),
                })}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* KHATMA MAP - one cell per page, coloured from real history. Cells
          are decorative; the summary line carries the same fact as text. */}
      {covered.size === 0 ? (
        <section className="mt-3 rounded-[26px] border border-line bg-surface px-4 py-3 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] font-black text-muted">{t("khatma.mapTitle")}</p>
            <p className="text-[10px] font-bold text-muted">
              {t("khatma.mapSummary", { done: 0, total })}
            </p>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
            <div className="h-full rounded-full bg-gold" style={{ width: "0%" }} />
          </div>
        </section>
      ) : (
      <section className="mt-3 rounded-[26px] border border-line bg-surface p-4 shadow-sm">
        <div className="mb-1 flex items-center justify-between px-1">
          <p className="text-[11px] font-black text-muted">{t("khatma.mapTitle")}</p>
          <p className="text-[10px] font-bold text-muted">
            {t("khatma.mapSummary", { done: covered.size, total })}
          </p>
        </div>
        <div className="grid grid-cols-[repeat(38,minmax(0,1fr))] gap-[3px]" aria-hidden="true">
          {Array.from({ length: total }, (_, i) => {
            const page = i + 1;
            const inWard = page >= wardFrom && page <= wardTo;
            const read = covered.has(page);
            return (
              <span
                key={page}
                className={`aspect-square rounded-[2px] ${
                  inWard ? "bg-primary ring-1 ring-primary" : read ? "bg-gold" : "bg-surface-2"
                }`}
              />
            );
          })}
        </div>
        <div className="mt-2.5 flex items-center gap-4 px-1 text-[10px] font-bold text-muted">
          <span className="flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-[3px] bg-gold" />
            {t("khatma.mapRead")}
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-[3px] bg-primary" />
            {t("khatma.mapToday")}
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-[3px] bg-surface-2 ring-1 ring-line" />
            {t("khatma.mapUnread")}
          </span>
        </div>
      </section>
      )}

      <button
        type="button"
        onClick={data.startNewKhatma}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border border-line bg-surface py-3 text-sm font-bold text-ink transition active:scale-[0.98]"
      >
        <Plus size={18} />
        {t("khatma.startNew")}
      </button>

      {/* WEEK NUMBERS */}
      <p className="mb-2 mt-6 px-1 text-[11px] font-black text-muted">{t("progress.weekSection")}</p>
      <div className="grid grid-cols-3 gap-2">
        <SummaryCard label={t("history.thisWeek")} value={`${data.weekRead}`} unit={t("week.pages")} />
        <SummaryCard label={t("history.wardDays")} value={`${data.totalDays}`} unit={t("week.days")} />
        <SummaryCard label={t("history.totalPages")} value={`${data.totalRead}`} unit={t("week.pages")} />
      </div>

      <Card className="mt-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-black text-ink">{t("progress.activityTitle")}</p>
          <p className="text-[10px] font-bold text-muted">
            {t("progress.activitySummary", { n: activeDays })}
          </p>
        </div>
        <div className="mt-2.5 flex h-7 items-stretch gap-[2px]" aria-hidden="true">
          {activity.map((day, i) => (
            <span
              key={day.key}
              className={`flex-1 rounded-[2px] ${
                day.pages === 0
                  ? "bg-surface-2"
                  : day.pages / busiestDay <= 0.34
                    ? "bg-gold/35"
                    : day.pages / busiestDay <= 0.67
                      ? "bg-gold/65"
                      : "bg-gold"
              } ${i === activity.length - 1 ? "ring-1 ring-gold-strong/50" : ""}`}
            />
          ))}
        </div>
        <div className="mt-1.5 flex items-center justify-between text-[9px] font-bold text-muted">
          <span>{t("progress.activityLess")}</span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-[2px] bg-surface-2" />
            <span className="h-2 w-2 rounded-[2px] bg-gold/35" />
            <span className="h-2 w-2 rounded-[2px] bg-gold/65" />
            <span className="h-2 w-2 rounded-[2px] bg-gold" />
          </span>
          <span>{t("progress.activityMore")}</span>
        </div>
      </Card>

      <Card className="mt-3 flex items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-2">
          <Sparkles size={16} className="text-gold-strong" />
          <span className="text-[11px] font-black text-ink">{t("progress.tadabburSessions")}</span>
        </div>
        <div className="text-end">
          <p className="text-lg font-black">{tadabburSessions}</p>
          <p className="text-[10px] text-muted">{t("progress.tadabburSessionsUnit")}</p>
        </div>
      </Card>

      {weekPages === 0 && data.totalRead === 0 && data.streak === 0 ? (
        <Card className="mt-3 px-4 py-5 text-center">
          <p className="text-[11px] font-bold text-muted">{t("progress.weekEmpty")}</p>
        </Card>
      ) : (
        <>
      <Card className="mt-3 flex flex-wrap items-center justify-between gap-3 p-4">
        <Stat icon={<Flame size={16} />} value={data.streak} label={t("stats.currentStreak")} />
        <Stat icon={<Trophy size={16} />} value={data.bestStreak} label={t("stats.bestStreak")} />
        <Stat icon={<Activity size={16} />} value={avg} label={t("stats.avgReading")} />
        <div className="text-end">
          <p className="text-[11px] text-muted">{t("stats.last30")}</p>
          <p className="text-lg font-black">
            {monthRead} {t("week.pages")}
          </p>
          <p className="text-[10px] text-muted">{t("stats.daysCount", { n: monthDays })}</p>
        </div>
      </Card>

      <Card className="mt-3 p-4">
        <div className="flex h-32 items-end justify-between gap-2">
          {bars.map((bar) => (
            <div key={bar.key} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
              <span className="text-[9px] font-bold text-muted">{bar.pages || ""}</span>
              <div
                className={`w-full max-w-8 rounded-t-lg transition-all ${
                  bar.pages > 0 ? "bg-gradient-to-t from-primary to-primary/60" : "bg-surface-2"
                }`}
                style={{ height: `${bar.pages > 0 ? Math.max(8, (bar.pages / maxBar) * 100) : 4}%` }}
              />
              <span className="text-[9px] text-muted">
                {getWeekdayShort(locale, parseKey(bar.key))}
              </span>
            </div>
          ))}
        </div>
      </Card>
      </>
      )}

      {/* A week report of zeros is not a report: the button only exists once
          there is at least one reading to share. */}
      {data.history.length > 0 && (
        <button
          type="button"
          onClick={() => void handleShareWeek()}
          className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gold text-sm font-black text-primary-deep shadow-md transition active:scale-[0.98]"
        >
          <Share2 size={16} />
          {t("stats.shareWeek")}
        </button>
      )}

      {/* COMPLETED KHATMAS */}
      <div className="mb-2 mt-6 flex items-center gap-1.5 px-1">
        <BookHeart size={15} className="text-gold-strong" />
        <p className="text-[11px] font-black text-muted">{t("khatma.completedList")}</p>
      </div>

      {completedList.length === 0 ? (
        <Card className="flex items-center gap-2.5 px-4 py-3">
          <Sparkles size={16} className="shrink-0 text-gold-strong" />
          <p className="text-[11px] font-bold text-muted">
            {t("khatma.noCompleted")} — {t("khatma.keepGoing")}
          </p>
        </Card>
      ) : (
        <div className="space-y-2">
          {completedList.map(([khatma, info]) => {
            const dedication = dedications[String(khatma)];
            const isGifting = gifting === khatma;
            return (
              <Card key={khatma} className="p-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-success-soft text-success">
                    <Check size={20} strokeWidth={3} />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-black">{t("khatma.completedN", { n: khatma })}</p>
                    <p className="mt-0.5 text-[11px] text-muted">
                      {formatLocaleShort(locale, info.date)} ·{" "}
                      {t("khatma.completedIn", { n: info.pages })}
                    </p>
                  </div>
                  <span className="rounded-full bg-gold-soft px-3 py-1 text-[10px] font-bold text-gold-strong">
                    {t("khatma.mashallah")}
                  </span>
                </div>
                {dedication ? (
                  <p className="mt-2.5 flex items-center gap-1.5 rounded-2xl bg-gold-soft/60 px-3 py-2 text-[11px] font-black text-gold-strong">
                    <Gift size={13} className="shrink-0" />
                    {t("khatma.dedicatedTo", { name: dedication.name })}
                  </p>
                ) : isGifting ? (
                  <div className="mt-2.5 flex gap-2 animate-fade-up">
                    <input
                      value={giftName}
                      onChange={(e) => setGiftName(e.target.value)}
                      placeholder={t("khatma.dedicatePh")}
                      maxLength={60}
                      aria-label={t("khatma.dedicatePh")}
                      className="h-10 min-w-0 flex-1 rounded-xl bg-surface-2 px-3 text-xs font-bold text-ink outline-none placeholder:font-normal placeholder:text-muted focus:ring-2 focus:ring-primary/40"
                    />
                    <button
                      type="button"
                      disabled={!giftName.trim()}
                      onClick={() => {
                        setDedications(saveDedication(khatma, giftName));
                        setGifting(null);
                        setGiftName("");
                      }}
                      className="h-10 shrink-0 rounded-xl bg-gold px-4 text-xs font-black text-primary-deep transition active:scale-95 disabled:opacity-40"
                    >
                      {t("khatma.dedicateSave")}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setGifting(khatma);
                      setGiftName("");
                    }}
                    className="mt-2.5 flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-surface-2 text-[11px] font-bold text-muted transition active:scale-[0.98]"
                  >
                    <Gift size={13} />
                    {t("khatma.dedicate")}
                  </button>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* READING LOG */}
      <div className="mb-2 mt-6 flex items-center justify-between px-1">
        <p className="text-[11px] font-black text-muted">{t("history.records")}</p>
        <span className="text-[10px] text-muted">
          {t("history.record", { n: data.history.length })}
        </span>
      </div>

      {data.history.length === 0 ? (
        <Card className="flex items-center gap-2.5 px-4 py-3 text-muted">
          <History size={16} className="shrink-0" />
          <p className="text-[11px] font-bold">{t("history.empty")}</p>
        </Card>
      ) : (
        <div className="space-y-2">
          {data.history.map((item) => (
            <Card key={item.id} className="flex items-center gap-3 p-3.5">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
                  item.completed ? "bg-primary-soft text-primary-ink" : "bg-surface-2 text-muted"
                }`}
              >
                <CalendarCheck2 size={18} />
              </div>
              <div className="flex-1">
                <p className="text-sm font-black">
                  {item.startPage} ← {item.endPage}
                </p>
                <p className="mt-0.5 text-[11px] text-muted">
                  {formatLocaleShort(locale, item.date)} · {t("history.khatma", { n: item.khatma })}
                  {item.mode === "manual" && ` · ${t("history.edit")}`} · {item.pages}{" "}
                  {t("week.pages")}
                  {!item.completed && ` · ${t("history.partial")}`}
                </p>
              </div>
              <span className="text-xs font-black text-gold-strong">{item.pages}</span>
            </Card>
          ))}
        </div>
      )}

      {data.history.length > 0 && (
        <button
          type="button"
          onClick={data.undoLastReading}
          className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-danger/30 bg-danger-soft text-xs font-bold text-danger transition active:scale-[0.98]"
        >
          <RotateCcw size={15} />
          {t("history.undo")}
        </button>
      )}
    </div>
  );
}

function SummaryCard({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <Card className="p-3.5 text-center">
      <p className="text-[10px] text-muted">{label}</p>
      <p className="mt-1 text-2xl font-black">{value}</p>
      <p className="text-[9px] text-muted">{unit}</p>
    </Card>
  );
}

function Stat({
  icon,
  value,
  label,
}: {
  icon: React.ReactNode;
  value: number;
  label: string;
}) {
  return (
    <div>
      <p className="flex items-center gap-1 text-[11px] text-muted">
        {icon}
        {label}
      </p>
      <p className="mt-0.5 text-lg font-black">{value}</p>
    </div>
  );
}
