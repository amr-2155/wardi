"use client";

/**
 * The ward plan: khatma length, the base ward, the automatic increase and the
 * day-by-day schedule it produces.
 *
 * It used to live inside Settings under "Display" - a place a reader would
 * never look for it - and the Library had a row that jumped straight there.
 * The plan belongs with the khatma it drives, so it is rendered on the
 * Progress screen: one screen for "where am I and what am I reading".
 */

import { BookOpen, CalendarRange, Clock3, Target } from "lucide-react";
import { useRef } from "react";
import { Card, NumberField } from "@/components/ui";
import { SettingsGroup } from "@/components/views/Settings";
import { formatLocaleDate, formatLocaleShort, useLocale } from "@/lib/locale";
import {
  currentPlanIndex,
  khatmaDaysAtPace,
  khatmaTargetDate,
  pagesPerDayForKhatma,
  planTimeline,
  wardEndPage,
} from "@/lib/ward";
import type { WardData } from "@/hooks/useWardData";

export function PlanSettings({ data }: { data: WardData }) {
  const { t, locale } = useLocale();
  const planAnchorRef = useRef<HTMLDivElement>(null);
  const auto = data.settings.autoIncrease;
  const steps = planTimeline(data.settings, 12);
  const currentIndex = currentPlanIndex(data.settings, data.today);
  const totalPages = data.settings.totalPages;
  const currentPage = data.settings.currentPage;
  /* The ward is a page range, not a page count: the reader picks where it
     starts and where it ends, and the length follows. The stored plan stays
     `currentPage` + `baseDailyPages`, so nothing about progress, carryover or
     the reader had to change — this screen just expresses it as a range. */
  const wardFrom = Math.min(totalPages, Math.max(1, currentPage));
  const wardTo = wardEndPage(wardFrom, Math.max(1, data.settings.baseDailyPages), totalPages);
  const wardLength = wardTo - wardFrom + 1;
  const todayFrom = data.wardRange.start;
  const todayTo = data.wardRange.end;
  const todayGrew = todayFrom !== wardFrom || todayTo !== wardTo;
  const khatmaDays = data.settings.khatmaDays;
  const paceForDuration = khatmaDays > 0 ? pagesPerDayForKhatma(currentPage, totalPages, khatmaDays) : 0;
  const daysAtCurrentPace = khatmaDaysAtPace(currentPage, totalPages, data.dailyPages);
  const applyDuration = (days: number) => {
    const pace = pagesPerDayForKhatma(currentPage, totalPages, days);
    data.updateSetting("khatmaDays", days);
    data.updateSetting("baseDailyPages", pace);
    data.updateSetting("dailyPages", pace);
  };
  const setWardEnd = (end: number) => {
    const pages = Math.max(1, Math.min(totalPages, end) - wardFrom + 1);
    data.updateSetting("baseDailyPages", pages);
    if (!auto) data.updateSetting("dailyPages", pages);
  };

  return (
<SettingsGroup title={t("settings.secWard")} icon={<BookOpen size={15} strokeWidth={2.4} />}>
      <Card className="space-y-4 p-4">
        {/* KHATMA DURATION — the reader says how long one khatma should take
            and the plan shows the pace that gets there. Applying it is an
            explicit tap; the number itself is saved either way. */}
        <div>
          <p className="mb-1 text-[11px] font-bold text-muted">{t("settings.khatmaLength")}</p>
          <div className="grid grid-cols-4 gap-2">
            {[30, 60, 90].map((days) => {
              const active = khatmaDays === days;
              return (
                <button
                  key={days}
                  type="button"
                  onClick={() => applyDuration(days)}
                  aria-pressed={active}
                  className={"rounded-xl px-2 py-2 text-[11px] font-black transition active:scale-95 " + (active ? "bg-primary text-primary-ink" : "bg-surface-2 text-muted")}
                >
                  {t("settings.khatmaDays", { n: days })}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => data.updateSetting("khatmaDays", khatmaDays > 0 ? 0 : 45)}
              aria-pressed={khatmaDays > 0 && ![30, 60, 90].includes(khatmaDays)}
              className={"rounded-xl px-2 py-2 text-[11px] font-black transition active:scale-95 " + (khatmaDays > 0 && ![30, 60, 90].includes(khatmaDays) ? "bg-primary text-primary-ink" : "bg-surface-2 text-muted")}
            >
              {t("settings.khatmaCustom")}
            </button>
          </div>
          {khatmaDays > 0 && (
            <div className="mt-3 space-y-3">
              <NumberField
                label={t("settings.khatmaDaysCustom")}
                value={khatmaDays}
                min={1}
                max={3650}
                onChange={(v) => data.updateSetting("khatmaDays", v)}
              />
              <div className="rounded-2xl bg-primary-soft p-4">
                <p className="text-[10px] text-muted">{t("settings.khatmaPaceNeeded")}</p>
                <p className="text-lg font-black">
                  {paceForDuration} {t("week.pages")}
                </p>
                <p className="mt-0.5 text-[10px] text-muted">
                  {t("settings.khatmaTargetDate", {
                    date: formatLocaleDate(locale, khatmaTargetDate(data.today, khatmaDays)),
                  })}
                </p>
              </div>
              <button
                type="button"
                onClick={() => applyDuration(khatmaDays)}
                className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-surface-2 text-[11px] font-black text-primary-ink transition active:scale-[0.98]"
              >
                <Target size={14} />
                {t("settings.khatmaApplyPace")}
              </button>
            </div>
          )}
          <p className="mt-1 text-[10px] text-muted">
            {khatmaDays > 0
              ? t("settings.khatmaDurationHint", { n: daysAtCurrentPace })
              : t("settings.khatmaLengthHint")}
          </p>
        </div>

        {/* WARD RANGE — "from page X to page Y" instead of a page count. */}
        <div className="border-t border-line pt-4">
          <p className="mb-1 text-[11px] font-bold text-muted">{t("settings.wardRange")}</p>
          <div className="grid grid-cols-2 gap-2">
            <NumberField
              label={t("settings.wardFrom")}
              value={wardFrom}
              min={1}
              max={totalPages}
              onChange={(v) => data.updateSetting("currentPage", v)}
            />
            <NumberField
              label={t("settings.wardTo")}
              value={wardTo}
              min={wardFrom}
              max={totalPages}
              onChange={setWardEnd}
            />
          </div>
          <p className="mt-1.5 text-[11px] font-black text-primary-ink">
            {t("settings.wardRangeLength", { n: wardLength })}
          </p>
          {todayGrew && (
            <p className="mt-1 text-[10px] text-muted">
              {t("settings.wardToday", { from: todayFrom, to: todayTo, n: data.todayPages })}
            </p>
          )}
          <p className="mt-1 text-[10px] text-muted">{t("settings.wardRangeHint")}</p>
        </div>
      </Card>

      {/* DEVELOPMENT */}
      <div className="mt-3">
        <Card className="p-4">
          {/* One growth choice, not two switches: the ward either stays fixed,
              grows after every khatma, or grows every set number of days. The
              stored settings keep both flags, but the screen only ever sets one
              of them, so "both on" can no longer happen by accident. */}
          <p className="mb-1.5 text-[11px] font-bold text-muted">{t("settings.growthMode")}</p>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: "fixed", label: t("settings.growthFixed") },
                { id: "khatma", label: t("settings.growthPerKhatma") },
                { id: "period", label: t("settings.growthPerPeriod") },
              ] as const
            ).map((opt) => {
              const active =
                opt.id === "fixed"
                  ? !auto && !data.settings.khatmaIncreaseEnabled
                  : opt.id === "khatma"
                    ? !auto && data.settings.khatmaIncreaseEnabled
                    : auto;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    if (opt.id === "period") {
                      data.updateSetting("khatmaIncreaseEnabled", false);
                      data.updateSetting("autoIncrease", true);
                      return;
                    }
                    /* Leaving the time-based growth has to freeze today's
                       ward, otherwise the reader silently drops back to the
                       old base amount. */
                    if (auto) data.updateSetting("dailyPages", data.dailyPages);
                    data.updateSetting("autoIncrease", false);
                    data.updateSetting("khatmaIncreaseEnabled", opt.id === "khatma");
                  }}
                  className={"rounded-xl px-2 py-2.5 text-[11px] font-black transition active:scale-95 " + (active ? "bg-primary text-primary-ink" : "bg-surface-2 text-muted")}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          {auto && (
            <div className="mt-4 animate-fade-up space-y-4 border-t border-line pt-4">
              <NumberField
                label={t("settings.increaseAmount")}
                value={data.settings.increaseAmount}
                onChange={(v) => data.updateSetting("increaseAmount", v)}
              />
              <NumberField
                label={t("settings.increaseEvery")}
                value={data.settings.increaseEveryDays}
                onChange={(v) => data.updateSetting("increaseEveryDays", v)}
              />
              <label className="block">
                <span className="mb-1.5 block text-[11px] font-bold text-muted">
                  {t("settings.startDate")}
                </span>
                <input
                  type="date"
                  value={data.settings.increaseStartDate}
                  onChange={(e) => data.updateSetting("increaseStartDate", e.target.value)}
                  className="w-full rounded-2xl bg-surface-2 px-4 py-3 text-sm font-bold outline-none transition focus:ring-2 focus:ring-primary/40"
                />
              </label>
              <div className="rounded-2xl bg-primary-soft p-4">
                <p className="text-[10px] text-muted">{t("settings.computedWard")}</p>
                <p className="text-lg font-black">
                  {data.dailyPages} {t("week.pages")}
                </p>
                <p className="mt-0.5 text-[10px] text-muted">
                  {t("settings.formula", { base: data.settings.baseDailyPages })}
                </p>
              </div>
            </div>
          )}
          {data.settings.khatmaIncreaseEnabled && (
            <div className="mt-4 animate-fade-up space-y-3 border-t border-line pt-4">
              {/* Presets for the amount the ward grows by after each khatma;
                  the custom case keeps the free field. */}
              <div className="grid grid-cols-4 gap-2">
                {[2, 3, 5].map((n) => {
                  const active = data.settings.khatmaIncreaseAmount === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() => data.updateSetting("khatmaIncreaseAmount", n)}
                      aria-pressed={active}
                      className={"rounded-xl px-2 py-2 text-[12px] font-black transition active:scale-95 " + (active ? "bg-primary text-primary-ink" : "bg-surface-2 text-muted")}
                    >
                      {n}
                    </button>
                  );
                })}
                <span className="flex items-center justify-center rounded-xl bg-surface-2 px-2 py-2 text-[11px] font-black text-muted">
                  {t("settings.khatmaCustom")}
                </span>
              </div>
              <NumberField
                label={t("settings.khatmaIncrease.amount")}
                value={data.settings.khatmaIncreaseAmount}
                min={0}
                max={100}
                onChange={(v) => data.updateSetting("khatmaIncreaseAmount", v)}
              />
            </div>
          )}
        </Card>
      </div>

      {/* QURAN */}
      <div className="mt-3">
        <Card className="p-4">
          <NumberField
            label={t("settings.totalPages")}
            value={data.settings.totalPages}
            onChange={(v) => data.updateSetting("totalPages", v)}
          />
        </Card>
      </div>

      <div ref={planAnchorRef} className="scroll-mt-3" aria-hidden />
      {/* PLAN — merged here from its own screen: the summary numbers already
          live in the ward cards above, so this is only the forward-looking
          part: the next increase and the 12-step schedule. */}
      {data.settings.autoIncrease && data.increaseInfo && (
        <Card className="mt-3 flex items-center gap-3 p-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary-ink">
            <Clock3 size={19} />
          </div>
          <div className="flex-1">
            <p className="text-[11px] text-muted">{t("plan.nextIncrease")}</p>
            <p className="text-sm font-black">{formatLocaleDate(locale, data.increaseInfo.date)}</p>
          </div>
          <div className="text-end">
            <p className="text-[10px] text-muted">
              {data.increaseInfo.daysLeft === 0
                ? t("plan.today")
                : t("plan.afterDays", { n: data.increaseInfo.daysLeft })}
            </p>
            <p className="text-sm font-black text-gold-strong">
              {data.increaseInfo.nextPages} {t("week.pages")}
            </p>
          </div>
        </Card>
      )}

      <p className="mb-2 mt-4 flex items-center gap-1.5 px-1 text-[11px] font-black text-muted">
        <CalendarRange size={13} />
        {t("plan.schedule")}
      </p>
      <Card className="p-2">
        {steps.map((step, idx) => {
          const isCurrent = idx === currentIndex;
          const isPast = idx < currentIndex;
          return (
            <div
              key={step.index}
              className={`flex items-center gap-3 rounded-2xl p-3 ${
                isCurrent ? "border border-gold/50 bg-gold-soft" : ""
              }`}
            >
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-black ${
                  isCurrent
                    ? "bg-gold text-primary-deep"
                    : isPast
                      ? "bg-primary-soft text-primary-ink"
                      : "bg-surface-2 text-muted"
                }`}
              >
                {step.pages}
              </div>
              <div className="flex-1">
                <p className="text-sm font-bold">
                  {t("plan.fromTo", { from: step.startDay, to: step.endDay })}
                  {isCurrent && (
                    <span className="ms-2 rounded-full bg-primary px-2 py-0.5 text-[9px] font-bold text-white">
                      {t("plan.here")}
                    </span>
                  )}
                </p>
                <p className="mt-0.5 text-[11px] text-muted">
                  {formatLocaleShort(locale, step.date)}
                </p>
              </div>
              <p className="text-sm font-black">
                {step.pages} {t("week.pages")}
              </p>
            </div>
          );
        })}
      </Card>
      <p className="mt-3 text-center text-[11px] text-muted">
        {t("plan.formula", {
          base: data.settings.baseDailyPages,
          inc: data.settings.increaseAmount,
        })}
      </p>
      </SettingsGroup>
  );
}
