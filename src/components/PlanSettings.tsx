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

import { BookOpen, CalendarRange, Clock3 } from "lucide-react";
import { useRef } from "react";
import { Card, NumberField } from "@/components/ui";
import { GrowthCell, SettingsGroup } from "@/components/views/Settings";
import { formatLocaleDate, formatLocaleShort, useLocale } from "@/lib/locale";
import { currentPlanIndex, planTimeline } from "@/lib/ward";
import type { WardData } from "@/hooks/useWardData";

export function PlanSettings({ data }: { data: WardData }) {
  const { t, locale } = useLocale();
  const planAnchorRef = useRef<HTMLDivElement>(null);
  const auto = data.settings.autoIncrease;
  const steps = planTimeline(data.settings, 12);
  const currentIndex = currentPlanIndex(data.settings, data.today);

  return (
<SettingsGroup title={t("settings.secWard")} icon={<BookOpen size={15} strokeWidth={2.4} />}>
      <Card className="space-y-4 p-4">
        {/* Khatma length: pick 30 or 60 days and the daily pages follow. The
            custom case is the daily-pages field right below. */}
        <div>
          <p className="mb-1 text-[11px] font-bold text-muted">{t("settings.khatmaLength")}</p>
          <div className="grid grid-cols-3 gap-2">
            {[30, 60].map((days) => {
              const remaining = Math.max(1, data.settings.totalPages - data.settings.currentPage + 1);
              const pages = Math.max(1, Math.ceil(remaining / days));
              const active =
                data.settings.baseDailyPages === pages &&
                Math.ceil(remaining / data.settings.baseDailyPages) === days;
              return (
                <button
                  key={days}
                  type="button"
                  onClick={() => {
                    data.updateSetting("baseDailyPages", pages);
                    data.updateSetting("dailyPages", pages);
                  }}
                  aria-pressed={active}
                  className={"rounded-xl px-2 py-2 text-[11px] font-black transition active:scale-95 " + (active ? "bg-primary text-primary-ink" : "bg-surface-2 text-muted")}
                >
                  {t("settings.khatmaDays", { n: days })}
                </button>
              );
            })}
            <span className="rounded-xl bg-surface-2 px-2 py-2 text-center text-[11px] font-black text-muted">
              {t("settings.khatmaCustom")}
            </span>
          </div>
          <p className="mt-1 text-[10px] text-muted">{t("settings.khatmaLengthHint")}</p>
        </div>

        <NumberField
          label={t("settings.lastPage")}
          value={data.settings.currentPage}
          onChange={(v) => data.updateSetting("currentPage", Math.min(data.settings.totalPages, v))}
        />
        {auto ? (
          <NumberField
            label={t("settings.baseWard")}
            value={data.settings.baseDailyPages}
            onChange={(v) => data.updateSetting("baseDailyPages", v)}
          />
        ) : (
          <NumberField
            label={t("settings.currentWard")}
            value={data.settings.dailyPages}
            onChange={(v) => data.updateSetting("dailyPages", v)}
          />
        )}
      </Card>

      {/* DEVELOPMENT */}
      <div className="mt-3">
        <Card className="p-4">
          {/* The two growth options sit side by side as one control; tapping a
              cell flips that option (they stay independent — both may be on)
              and its sub-settings unfold underneath. */}
          <div className="grid grid-cols-2 gap-2.5">
            <GrowthCell
              checked={auto}
              onChange={() => data.toggleAutoIncrease()}
              label={t("settings.autoIncrease")}
              description={t("settings.autoIncreaseDesc")}
            />
            <GrowthCell
              checked={data.settings.khatmaIncreaseEnabled}
              onChange={(v) => data.updateSetting("khatmaIncreaseEnabled", v)}
              label={t("settings.khatmaIncrease.title")}
              description={t("settings.khatmaIncrease.desc")}
            />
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
            <div className="mt-4 animate-fade-up border-t border-line pt-4">
              <NumberField
                label={t("settings.khatmaIncrease.amount")}
                value={data.settings.khatmaIncreaseAmount}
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
