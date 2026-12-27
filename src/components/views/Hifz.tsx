"use client";

import { useMemo, useState } from "react";
import { BookCheck, BookOpen, CalendarCheck2, RotateCcw, Sparkles } from "lucide-react";
import { Card, ScreenHeader, SectionLabel, SegmentControl, Toggle } from "@/components/ui";
import { useLocale } from "@/lib/locale";
import type { QuranData } from "@/hooks/useQuran";
import { getGlobalId } from "@/lib/quran/validate";
import {
  completeNew,
  dayKey,
  daysBetween,
  hifzStreak,
  defaultHifzPlan,
  defaultHifzProgress,
  loadHifz,
  markReviewed,
  memorizedCount,
  saveHifz,
  todayView,
  type HifzChapter,
  type HifzOrder,
  type HifzSegment,
  type HifzState,
} from "@/lib/hifz";

/**
 * Memorisation plan.
 *
 * One screen: what to memorise today, what is due for review, and the three
 * numbers that shape both. The defaults come from lib/hifz.ts and every one of
 * them is adjustable here — the plan is a suggestion, never a rule imposed on
 * him. Nothing is scheduled by guesswork: a portion becomes a review unit only
 * after he presses the "memorised" button, and its next review date follows
 * from the intervals in that module.
 */
export function HifzView({
  quran,
  onBack,
  onOpenAyah,
}: {
  quran: QuranData;
  onBack: () => void;
  onOpenAyah: (page: number, ref: string) => void;
}) {
  const { t } = useLocale();
  const chapters: HifzChapter[] = useMemo(
    () =>
      (quran.dataset?.chapters ?? []).map((c) => ({
        id: c.id,
        name: c.name,
        ayahCount: c.ayahCount,
      })),
    [quran.dataset],
  );
  const [state, setState] = useState<HifzState>(() => loadHifz(chapters));
  const [confirmReset, setConfirmReset] = useState(false);
  const today = dayKey();
  const view = useMemo(() => todayView(state, chapters, today), [state, chapters, today]);
  /* Days that actually had memorisation or review, counted back from today. */
  const streak = useMemo(() => hifzStreak(state.progress, today), [state.progress, today]);
  const memorized = memorizedCount(state.progress);

  const commit = (next: HifzState) => {
    setState(next);
    saveHifz(next);
  };

  const setPlan = (patch: Partial<HifzState["plan"]>) => {
    commit({ ...state, plan: { ...state.plan, ...patch } });
  };

  const chapterName = (id: number) =>
    chapters.find((c) => c.id === id)?.name ?? String(id);

  /** Printed page of an ayah, so "open" lands on the right page and lights it. */
  const openRef = (surah: number, ayah: number) => {
    if (!quran.dataset || !quran.meta) return;
    const gid = getGlobalId(surah, ayah, quran.dataset.chapters);
    if (gid === null) return;
    const page = quran.meta.pageByAyah[gid - 1];
    if (page === undefined) return;
    onOpenAyah(page, `${surah}:${ayah}`);
  };

  const reviewLabel = (segment: HifzSegment) => {
    const anchor = segment.lastReview ?? segment.learnedOn;
    return t("hifz.reviewDue", { n: String(Math.max(0, daysBetween(anchor, today))) });
  };

  if (!quran.dataset) {
    return (
      <div className="mx-auto min-h-dvh w-full max-w-lg px-5 py-5">
        <ScreenHeader title={t("hifz.title")} onBack={onBack} />
        <p className="mt-6 text-center text-xs font-bold text-muted">{t("app.loading")}</p>
      </div>
    );
  }

  return (
    <div className="mx-auto min-h-dvh w-full max-w-lg px-5 py-5 pb-10">
      <ScreenHeader title={t("hifz.title")} subtitle={t("hifz.subtitle")} onBack={onBack} />

      {/* STREAK — the one number that says whether the plan is being kept. */}
      <div className="mt-4 flex items-center gap-2.5 rounded-2xl bg-gold-soft px-4 py-3">
        <CalendarCheck2 size={17} className="shrink-0 text-gold-strong" />
        <p className="flex-1 text-[12.5px] font-black text-gold-strong">
          {streak > 0 ? t("hifz.streak", { n: String(streak) }) : t("hifz.streakStart")}
        </p>
      </div>

      {/* TODAY — the new portion */}
      <Card className="mt-5 p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gold-soft text-gold-strong">
            <Sparkles size={20} />
          </div>
          <div className="flex-1">
            <p className="text-[11px] text-muted">{t("hifz.todayNew")}</p>
            {view.newGroups.length > 0 ? (
              <p className="text-lg font-black">
                {view.newGroups
                  .map(
                    (g) =>
                      `${chapterName(g.surah)} ${
                        g.from === g.to
                          ? String(g.from)
                          : t("hifz.range", { from: String(g.from), to: String(g.to) })
                      }`,
                  )
                  .join(" · ")}
              </p>
            ) : (
              <p className="text-sm font-black text-primary-ink">
                {view.finished
                  ? t("hifz.finished")
                  : view.newDone
                    ? t("hifz.todayDone")
                    : t("hifz.none")}
              </p>
            )}
            {view.newRefs.length > 0 && (
              <p className="mt-0.5 text-[11px] font-bold text-muted">
                {t("hifz.countAyahs", { n: String(view.newRefs.length) })}
              </p>
            )}
          </div>
        </div>
        {view.newRefs.length > 0 && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                const first = view.newRefs[0];
                if (first) openRef(first.surah, first.ayah);
              }}
              className="flex h-11 items-center justify-center gap-1.5 rounded-2xl bg-surface-2 text-xs font-black text-ink transition active:scale-[0.98]"
            >
              <BookOpen size={15} /> {t("hifz.open")}
            </button>
            <button
              type="button"
              onClick={() => commit(completeNew(state, chapters, today))}
              className="flex h-11 items-center justify-center gap-1.5 rounded-2xl bg-gold text-xs font-black text-primary-deep transition active:scale-[0.98]"
            >
              <BookCheck size={15} /> {t("hifz.markDone")}
            </button>
          </div>
        )}
      </Card>

      {/* REVIEW — what is due today */}
      <SectionLabel>{t("hifz.review")}</SectionLabel>
      {view.due.length === 0 ? (
        <p className="mb-5 mt-2 px-1 text-[11px] font-bold text-muted">{t("hifz.reviewEmpty")}</p>
      ) : (
        <Card className="mt-2 p-2">
          {view.due.map((segment) => (
            <div
              key={segment.id}
              className="flex items-center gap-2 rounded-2xl p-2.5"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-ink">
                <CalendarCheck2 size={16} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">
                  {chapterName(segment.surah)}{" "}
                  {segment.from === segment.to
                    ? String(segment.from)
                    : t("hifz.range", {
                        from: String(segment.from),
                        to: String(segment.to),
                      })}
                </p>
                <p className="text-[10px] font-bold text-muted">{reviewLabel(segment)}</p>
              </div>
              <button
                type="button"
                onClick={() => openRef(segment.surah, segment.from)}
                aria-label={t("hifz.open")}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface-2 text-ink transition active:scale-95"
              >
                <BookOpen size={15} />
              </button>
              <button
                type="button"
                onClick={() => commit({ ...state, progress: markReviewed(state.progress, segment.id, today) })}
                className="h-9 shrink-0 rounded-xl bg-primary px-3 text-[11px] font-black text-white transition active:scale-95"
              >
                {t("hifz.reviewed")}
              </button>
            </div>
          ))}
        </Card>
      )}

      {/* SETTINGS — the plan is his */}
      <SectionLabel>{t("hifz.settings")}</SectionLabel>
      <Card className="mt-2 space-y-4 p-4">
        <div>
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-bold">
              {t("hifz.ayahsPerDay")}{" "}
              <span className="text-sm font-black text-gold-strong">{state.plan.ayahsPerDay}</span>
            </p>
          </div>
          <div className="mt-2 flex gap-1.5">
            {[1, 2, 3, 5, 7, 10].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setPlan({ ayahsPerDay: n })}
                className={`h-9 flex-1 rounded-xl text-xs font-black transition ${
                  state.plan.ayahsPerDay === n
                    ? "bg-primary text-white"
                    : "bg-surface-2 text-muted"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-bold">
              {t("hifz.reviewsPerDay")}{" "}
              <span className="text-sm font-black text-gold-strong">{state.plan.reviewsPerDay}</span>
            </p>
          </div>
          <div className="mt-2 flex gap-1.5">
            {[0, 5, 10, 20, 40].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setPlan({ reviewsPerDay: n })}
                className={`h-9 flex-1 rounded-xl text-xs font-black transition ${
                  state.plan.reviewsPerDay === n
                    ? "bg-primary text-white"
                    : "bg-surface-2 text-muted"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="text-xs font-bold">{t("hifz.order")}</p>
          <div className="mt-2">
            <SegmentControl<HifzOrder>
              options={[
                { value: "from-end", label: t("hifz.orderFromEnd") },
                { value: "from-start", label: t("hifz.orderFromStart") },
              ]}
              value={state.plan.order}
              onChange={(order) => {
                // The order is the shape of the whole plan: changing it after
                // portions exist would re-walk ayahs he already memorised, so
                // it stays fixed once there is progress to lose.
                if (state.progress.segments.length > 0) return;
                commit({
                  plan: { ...state.plan, order },
                  progress: defaultHifzProgress(order),
                });
              }}
            />
          </div>
          {state.progress.segments.length > 0 && (
            <p className="mt-1.5 text-[10px] font-bold text-muted">{t("hifz.orderLocked")}</p>
          )}
        </div>

        <Toggle
          checked={state.plan.paused}
          onChange={(paused) => setPlan({ paused })}
          label={t("hifz.paused")}
          description={t("hifz.pausedDesc")}
        />

        <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
          <p className="text-[11px] font-bold text-muted">
            {t("hifz.memorized")}:{" "}
            <span className="font-black text-ink">
              {memorized} {t("hifz.ayahs")}
            </span>
          </p>
          <button
            type="button"
            onClick={() => {
              if (!confirmReset) {
                setConfirmReset(true);
                return;
              }
              setConfirmReset(false);
              commit({
                plan: defaultHifzPlan(),
                progress: defaultHifzProgress(),
              });
            }}
            className="flex items-center gap-1 rounded-xl bg-surface-2 px-3 py-2 text-[11px] font-black text-danger transition active:scale-95"
          >
            <RotateCcw size={13} />
            {confirmReset ? t("hifz.resetYes") : t("hifz.reset")}
          </button>
        </div>
      </Card>

      <p className="mt-4 text-center text-[11px] text-muted">{t("hifz.planNote")}</p>
    </div>
  );
}
