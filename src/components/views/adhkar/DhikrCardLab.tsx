"use client";

import { Check, ChevronLeft, ChevronRight, X } from "lucide-react";
import type { DhikrItem } from "@/data/adhkar";
import { useLocale } from "@/lib/locale";
import { VersesMushaf } from "@/components/views/adhkar/VersesMushaf";

/**
 * Three design takes on the adhkar card, for the reader to choose from.
 *
 * The material does not change between them: the same cream paper, the same
 * palette tokens (--gold, --ink, --surface), the same Arabic text with its
 * tashkeel untouched. What changes is the composition:
 *
 *   1. Book page  — no card frame: one paper page, hairline rules, a single
 *      full-width the Done button bar, page numbers as a quiet row.
 *   2. Focused panel  — a gold spine down the page edge, the dhikr as the hero,
 *      the narration in a footer strip, and the Done button as a round button beside it.
 *   3. Calm grid  — a tinted header band carrying the badges, a fixed body
 *      that scrolls inside, and a wide soft the Done button inside the card.
 *
 * All three keep the same rules: equal card heights, long text scrolls inside
 * the card, notes and the source never below 14px, RTL by logical properties.
 * This file is a lab: it is rendered only when the reader asks for a variant,
 * and it goes away once he picks one.
 */
export type CardVariant = 1 | 2 | 3;

export function DhikrCardLab({
  variant,
  item,
  title,
  index,
  total,
  current,
  target,
  remaining,
  stillOwed,
  digits,
  onDone,
  onPrev,
  onNext,
  onExit,
}: {
  variant: CardVariant;
  item: DhikrItem;
  title: string;
  index: number;
  total: number;
  current: number;
  target: number;
  remaining: number;
  stillOwed: boolean;
  digits: Intl.NumberFormat;
  onDone: () => void;
  onPrev: () => void;
  onNext: () => void;
  onExit: () => void;
}) {
  const { t, locale } = useLocale();
  const page = t("adhkar.pageCounter", {
    i: digits.format(index + 1),
    n: digits.format(total),
  });
  const isLast = index === total - 1;
  const kind = item.type === "quran" ? t("adhkar.quran") : t("adhkar.sunnah");
  const grade = item.type !== "quran" ? t(`adhkar.authenticity.${item.authenticity}`) : null;
  const sourceText =
    locale === "ar"
      ? item.source.replace(/[0-9]/g, (d) => String.fromCharCode(0x0660 + Number(d)))
      : item.source;
  const body =
    item.type === "quran" ? (
      <VersesMushaf text={item.text} source={item.source} noAyahMark={item.noAyahMark} />
    ) : (
      <p className="break-words whitespace-pre-line text-ink text-dhikr">{item.text}</p>
    );
  const count = (
    <span className="num-ltr text-[13px] font-black tabular-nums text-muted">
      {digits.format(current)}/{digits.format(target)}
    </span>
  );
  const left = (
    <span className="text-[14px] font-bold text-muted">
      {stillOwed
        ? t("adhkar.remaining", { n: digits.format(remaining) }).replace(/\u0651|\u064D/g, "")
        : t("adhkar.done")}
    </span>
  );
  const doneLabel = isLast && !stillOwed ? t("adhkar.finish") : t("adhkar.done");

  if (variant === 1) {
    return (
      <div className="fixed inset-0 z-40 mx-auto flex w-full max-w-lg flex-col bg-[var(--bg)] px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between gap-3">
          <button type="button" onClick={onExit} aria-label={t("adhkar.exit")}
            className="flex h-9 w-9 items-center justify-center rounded-full text-muted transition active:scale-90">
            <X size={18} />
          </button>
          <span className="min-w-0 flex-1 truncate text-center text-[13px] font-black text-ink">{title}</span>
          <span className="num-ltr text-[12px] font-bold tabular-nums text-muted">{page}</span>
        </div>

        <div className="mt-3 flex min-h-0 flex-1 flex-col border-y border-gold/35 py-4">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[13px] font-black tracking-wide text-gold-strong">{kind}</span>
            <span className="flex items-center gap-2 text-[13px] font-bold text-muted">
              {grade && <span>{grade}</span>}
              {count}
            </span>
          </div>
          <div className="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain pe-1">
            {item.title && <p className="card-title mb-2 text-center">{item.title}</p>}
            {body}
            <div className="mt-3">{left}</div>
          </div>
          {/* the narration and the reference stay on the page, below the
              scrolling text, so they are readable without hunting */}
          <div className="mt-3 shrink-0 border-t border-line/70 pt-3">
            {item.note && <p className="card-note mb-1 break-words">{item.note}</p>}
            <p className="card-source break-words" style={{ fontSize: 14, lineHeight: 1.45 }}>{sourceText}</p>
          </div>
        </div>

        <button type="button" onClick={onDone}
          className="mt-3 flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-primary text-[15px] font-black text-white shadow-[0_10px_24px_-16px_var(--primary)] transition active:scale-[0.99]">
          <Check size={19} strokeWidth={3} />
          {doneLabel}
        </button>
        <div className="mt-2 flex items-center justify-between">
          <button type="button" onClick={onPrev} disabled={index === 0} aria-label={t("adhkar.prev")}
            className="flex h-10 w-10 items-center justify-center rounded-full text-ink disabled:opacity-25">
            <ChevronRight size={22} className="ltr:rotate-180" />
          </button>
          <span className="num-ltr text-[12px] font-bold tabular-nums text-muted">{page}</span>
          <button type="button" onClick={onNext} disabled={isLast} aria-label={t("adhkar.next")}
            className="flex h-10 w-10 items-center justify-center rounded-full text-ink disabled:opacity-25">
            <ChevronLeft size={22} className="ltr:rotate-180" />
          </button>
        </div>
      </div>
    );
  }

  if (variant === 2) {
    return (
      <div className="fixed inset-0 z-40 mx-auto flex w-full max-w-lg flex-col bg-[var(--bg)] px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between gap-3">
          <button type="button" onClick={onExit} aria-label={t("adhkar.exit")}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-surface-2 text-muted transition active:scale-90">
            <X size={17} />
          </button>
          <span className="min-w-0 flex-1 truncate text-center text-[13px] font-black text-ink">{title}</span>
          <span className="num-ltr text-[12px] font-bold tabular-nums text-muted">{page}</span>
        </div>

        <div className="relative mt-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-[26px] bg-surface shadow-[0_18px_40px_-34px_var(--ink)]">
          <span aria-hidden className="absolute inset-y-0 start-0 w-[5px] bg-gradient-to-b from-gold via-gold-strong to-gold" />
          <div className="flex shrink-0 items-center justify-between gap-2 px-5 pt-4">
            <span className="text-[12px] font-black tracking-[0.08em] text-gold-strong">{kind}</span>
            <span className="flex items-center gap-3 text-[13px] font-bold text-muted">
              {grade && <span>{grade}</span>}
              {count}
            </span>
          </div>
          <div className="mt-2 min-h-0 flex-1 overflow-y-auto overscroll-contain px-5">
            {item.title && <p className="card-title mb-2 text-center">{item.title}</p>}
            {body}
            <div className="mt-3">{left}</div>
          </div>
          <div className="shrink-0 border-t border-line/80 px-5 pb-3 pt-3">
            {item.note && <p className="card-note mb-1 break-words">{item.note}</p>}
            <p className="card-source break-words" style={{ fontSize: 14, lineHeight: 1.45 }}>{sourceText}</p>
          </div>
          <div className="flex shrink-0 items-center justify-between border-t border-line/80 px-5 py-3">
            <div className="flex items-center gap-2">
              <button type="button" onClick={onPrev} disabled={index === 0} aria-label={t("adhkar.prev")}
                className="flex h-10 w-10 items-center justify-center rounded-full border border-line text-ink disabled:opacity-25">
                <ChevronRight size={20} className="ltr:rotate-180" />
              </button>
              <button type="button" onClick={onNext} disabled={isLast} aria-label={t("adhkar.next")}
                className="flex h-10 w-10 items-center justify-center rounded-full border border-line text-ink disabled:opacity-25">
                <ChevronLeft size={20} className="ltr:rotate-180" />
              </button>
            </div>
            <button type="button" onClick={onDone} aria-label={doneLabel}
              className="flex h-14 w-14 items-center justify-center rounded-full bg-primary text-white shadow-[0_12px_26px_-14px_var(--primary)] transition active:scale-95">
              <Check size={26} strokeWidth={3} />
            </button>
          </div>
        </div>
        <p className="mt-2 text-center text-[12px] font-bold text-muted">{doneLabel}</p>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-40 mx-auto flex w-full max-w-lg flex-col bg-[var(--bg)] px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={onExit} aria-label={t("adhkar.exit")}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-surface-2 text-muted transition active:scale-90">
          <X size={17} />
        </button>
        <span className="min-w-0 flex-1 truncate text-center text-[13px] font-black text-ink">{title}</span>
        <span className="num-ltr text-[12px] font-bold tabular-nums text-muted">{page}</span>
      </div>

      <div className="mt-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-[24px] border border-gold/30 bg-surface">
        <div className="flex shrink-0 items-center justify-between gap-2 bg-gold-soft/60 px-4 py-2.5">
          <span className="rounded-full bg-surface/80 px-2.5 py-1 text-[12px] font-black text-gold-strong">{kind}</span>
          <span className="flex items-center gap-2">
            {grade && (
              <span className="rounded-full bg-surface/80 px-2.5 py-1 text-[12px] font-black text-gold-strong">{grade}</span>
            )}
            <span className="num-ltr rounded-full bg-surface/80 px-2.5 py-1 text-[12px] font-black tabular-nums text-ink">
              {digits.format(current)}/{digits.format(target)}
            </span>
          </span>
        </div>
        <div className="relative min-h-0 flex-1">
          <div className="h-full overflow-y-auto overscroll-contain px-5 py-4">
            {item.title && <p className="card-title mb-2 text-center">{item.title}</p>}
            {body}
            <div className="mt-3">{left}</div>
          </div>
          <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-[var(--surface)] to-transparent" />
        </div>
        <div className="shrink-0 border-t border-line/70 px-4 py-3">
          {item.note && <p className="card-note mb-1.5 break-words">{item.note}</p>}
          <p className="card-source break-words text-end" style={{ fontSize: 14, lineHeight: 1.45 }}>{sourceText}</p>
          <button type="button" onClick={onDone}
            className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gold-soft text-[14px] font-black text-gold-strong transition active:scale-[0.99]">
            <Check size={18} strokeWidth={3} />
            {doneLabel}
          </button>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-center gap-2">
        <button type="button" onClick={onPrev} disabled={index === 0} aria-label={t("adhkar.prev")}
          className="flex h-10 flex-1 items-center justify-center gap-1 rounded-xl bg-surface-2 text-[12px] font-black text-ink disabled:opacity-30">
          <ChevronRight size={16} className="ltr:rotate-180" />
          {t("adhkar.prev")}
        </button>
        <button type="button" onClick={onNext} disabled={isLast} aria-label={t("adhkar.next")}
          className="flex h-10 flex-1 items-center justify-center gap-1 rounded-xl bg-surface-2 text-[12px] font-black text-ink disabled:opacity-30">
          {t("adhkar.next")}
          <ChevronLeft size={16} className="ltr:rotate-180" />
        </button>
      </div>
    </div>
  );
}
