"use client";

import { Check, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useCallback, useLayoutEffect, useRef } from "react";
import type { CSSProperties } from "react";
import { Card } from "@/components/ui";
import type { DhikrItem } from "@/data/adhkar";
import { useLocale } from "@/lib/locale";
import { VersesMushaf } from "@/components/views/adhkar/VersesMushaf";

/**
 * The existing adhkar card, unchanged in shape, offered at two spacing rhythms.
 *
 * The frame, the cream paper, the badges row, the rule and the Done button all
 * stay as they are. What differs is the scale and the rhythm: how big the
 * title, the body, the note and the source are, how much air sits between
 * them, and how tall the Done button is. Both keep the same rules: nothing
 * below 14px for the note and the source, one card height for every dhikr, and
 * long text scrolling inside the card instead of stretching it.
 *
 * Temporary: rendered only when the reader asks for a rhythm, and removed once
 * he picks one.
 */
export type CardRhythm = "dense" | "roomy";

/* The smallest scale the body may shrink to before it stops being a mushaf and
   becomes fine print. At the dense body size (1.85rem) this floor is ~15px. */
const MIN_SCALE = 0.5;

const RHYTHMS: Record<
  CardRhythm,
  { vars: CSSProperties; body: string; badge: string; done: string; lead: string }
> = {
  dense: {
    vars: {
      "--card-pad": "18px",
      "--type-title": "15px",
      "--type-note": "14px",
      "--type-source": "14px",
      "--lh-title": "1.4",
      "--lh-note": "1.45",
      "--lh-source": "1.4",
      "--lh-body": "1.58",
      "--gap-title": "8px",
      "--gap-block": "10px",
    } as CSSProperties,
    body: "text-[1.85rem] leading-[1.58]",
    badge: "h-6 px-2.5 text-[12px] font-black",
    done: "h-11 w-40 text-[14px]",
    lead: "mb-2",
  },
  roomy: {
    vars: {
      "--card-pad": "24px",
      "--type-title": "17px",
      "--type-note": "15px",
      "--type-source": "14px",
      "--lh-title": "1.5",
      "--lh-note": "1.6",
      "--lh-source": "1.45",
      "--lh-body": "1.78",
      "--gap-title": "14px",
      "--gap-block": "16px",
    } as CSSProperties,
    body: "text-[2.15rem] leading-[1.78]",
    badge: "h-[26px] px-3 text-[13px] font-black",
    done: "h-12 w-full text-[15px]",
    lead: "mb-3",
  },
};

export function DhikrCardRhythm({
  rhythm, item, title, index, total, current, target, remaining, stillOwed,
  digits, progress, onDone, onPrev, onNext, onExit,
}: {
  rhythm: CardRhythm;
  item: DhikrItem;
  title: string;
  index: number;
  total: number;
  current: number;
  target: number;
  remaining: number;
  stillOwed: boolean;
  digits: Intl.NumberFormat;
  progress: number;
  onDone: () => void;
  onPrev: () => void;
  onNext: () => void;
  onExit: () => void;
}) {
  const { t, locale } = useLocale();
  const r = RHYTHMS[rhythm];
  const isLast = index === total - 1;
  const counter = t("adhkar.pageCounter", {
    i: digits.format(index + 1),
    n: digits.format(total),
  });
  const sourceText =
    locale === "ar"
      ? item.source.replace(/[0-9]/g, (d) => String.fromCharCode(0x0660 + Number(d)))
      : item.source;
  /* The body must fit the card whole: no scroll, no clipped line. The scale is
     found by binary search against the height the card actually leaves for it,
     so the longest dhikr (the last two verses of al-Baqarah) and the shortest
     both fill the same frame. */
  const fitBoxRef = useRef<HTMLDivElement | null>(null);
  const fitInnerRef = useRef<HTMLDivElement | null>(null);

  const fitText = useCallback(() => {
    const box = fitBoxRef.current;
    const inner = fitInnerRef.current;
    if (!box || !inner) return;
    const room = box.getBoundingClientRect().height;
    if (!room) return;
    const fits = (scale: number) => {
      inner.style.zoom = String(scale);
      return inner.getBoundingClientRect().height <= room + 0.5;
    };
    inner.style.zoom = "1";
    let scale = 1;
    if (!fits(1)) {
      if (!fits(MIN_SCALE)) {
        scale = MIN_SCALE;
        inner.style.zoom = String(MIN_SCALE);
      } else {
        let lo = MIN_SCALE;
        let hi = 1;
        for (let i = 0; i < 12; i += 1) {
          const mid = (lo + hi) / 2;
          if (fits(mid)) lo = mid;
          else hi = mid;
        }
        scale = lo;
        inner.style.zoom = String(lo);
      }
    }
    const base = parseFloat(getComputedStyle(inner).fontSize) || 0;
    inner.dataset.fitScale = scale.toFixed(3);
    inner.dataset.fitPx = (base * scale).toFixed(1);
  }, []);

  useLayoutEffect(() => {
    fitText();
    const box = fitBoxRef.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => fitText());
    observer.observe(box);
    if (typeof document !== "undefined" && document.fonts?.ready) {
      void document.fonts.ready.then(() => fitText());
    }
    return () => observer.disconnect();
  }, [fitText, rhythm, item.id]);

  return (
    <div className="fixed inset-0 z-40 mx-auto flex w-full max-w-lg flex-col bg-[var(--bg)] px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] animate-fade-up">
      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={onExit} aria-label={t("adhkar.exit")}
          className="flex h-10 w-10 items-center justify-center rounded-2xl bg-surface-2 text-muted transition active:scale-90">
          <X size={17} />
        </button>
        <span className="min-w-0 flex-1 truncate text-center text-xs font-black text-muted">{title}</span>
        <span className="num-ltr text-xs font-black tabular-nums text-muted">{counter}</span>
      </div>

      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
        <div className="h-full rounded-full bg-gradient-to-l from-gold to-gold-strong transition-[width] duration-300 ease-out"
          style={{ width: `${progress}%` }} />
      </div>

      <div className="relative mt-3 flex min-h-0 flex-1 flex-col">
        <Card
          className={`dhikr-card flex min-h-0 flex-1 flex-col overflow-hidden p-0 ${
            item.type === "quran" ? "bg-gold-soft/40" : ""
          }`}
          style={{
            ...r.vars,
            /* A held object, not a floating surface: a clear edge, a deep soft
               shadow under it, and a hairline of light along the top. */
            borderColor: "color-mix(in oklab, var(--gold) 42%, transparent)",
            boxShadow:
              "0 30px 56px -38px color-mix(in oklab, var(--ink) 78%, transparent), 0 10px 22px -20px color-mix(in oklab, var(--ink) 45%, transparent), 0 1px 0 color-mix(in oklab, #fff 70%, transparent) inset",
          }}
        >
          <div className="flex shrink-0 flex-wrap items-center gap-1.5 px-[var(--card-pad)] pt-5">
            <span className={`card-badge bg-gold-soft text-gold-strong ${r.badge}`}>
              {item.type === "quran" ? t("adhkar.quran") : t("adhkar.sunnah")}
            </span>
            <span className={`card-badge bg-surface-2 text-ink ${r.badge}`}>
              <span dir="ltr" className="inline-flex items-baseline gap-1 tabular-nums">
                <span>{digits.format(current)}</span>
                <span aria-hidden className="opacity-50">/</span>
                <span>{digits.format(target)}</span>
              </span>
            </span>
            {item.type !== "quran" && (
              <span className={`card-badge ms-auto bg-gold-soft text-gold-strong ${r.badge}`}>
                {t(`adhkar.authenticity.${item.authenticity}`)}
              </span>
            )}
          </div>
          <div className="card-rule mx-[var(--card-pad)] mt-3 shrink-0" aria-hidden />

          <div ref={fitBoxRef} className="flex min-h-0 flex-1 flex-col justify-center overflow-hidden px-[var(--card-pad)] py-3">
            <div ref={fitInnerRef} className="flex shrink-0 flex-col">
            <div className={`dhikr-lead flex items-center justify-center ${r.lead}`}>
              <span className="text-[14px] font-bold text-muted">
                {stillOwed
                  ? t("adhkar.remaining", { n: digits.format(remaining) }).replace(/\u0651|\u064D/g, "")
                  : t("adhkar.done")}
              </span>
            </div>
            {item.title && <p className="card-title mb-2 text-center">{item.title}</p>}
            {item.type === "quran" ? (
              <VersesMushaf text={item.text} source={item.source} noAyahMark={item.noAyahMark} />
            ) : (
              <p className={`break-words whitespace-pre-line text-ink text-dhikr ${r.body}`}>{item.text}</p>
            )}
            </div>
          </div>

          <div className="shrink-0 px-[var(--card-pad)]">
            <div className="card-rule" aria-hidden />
            {item.note && <p className="card-note mt-2 break-words">{item.note}</p>}
            <p className="card-source mt-1.5 break-words" style={{ fontSize: 14, lineHeight: 1.45 }}>
              {sourceText}
            </p>
          </div>

          {/* The counter IS the button: one full-width target that fills as
              the repetitions land, with the count inside it. A thumb reaching
              for a small pill loses the place in the text; a bar across the
              bottom of the card is found without looking. */}
          <div className="shrink-0 px-[var(--card-pad)] pb-4 pt-3">
            <button
              type="button"
              onClick={onDone}
              aria-label={isLast && !stillOwed ? t("adhkar.finish") : t("adhkar.done")}
              className="relative flex h-[60px] w-full items-center justify-between overflow-hidden rounded-2xl border border-gold/70 bg-gold-soft/70 px-4 transition active:scale-[0.99]"
            >
              <span
                aria-hidden
                className="absolute inset-y-0 start-0 bg-gold transition-[width] duration-300 ease-out"
                style={{ width: `${Math.min(100, Math.round((current / Math.max(1, target)) * 100))}%` }}
              />
              <span className="relative flex items-center gap-2.5">
                <Check size={22} strokeWidth={3} className="text-primary-deep" />
                <span className="flex flex-col items-start leading-tight">
                  <span className="text-[17px] font-black text-primary-deep">
                    {isLast && !stillOwed ? t("adhkar.finish") : t("adhkar.done")}
                  </span>
                  {/* Says what the bar does, so nobody has to guess that the
                      whole width is the counter. */}
                  <span className="text-[11px] font-bold text-primary-deep/70">
                    {t("adhkar.tapCounts")}
                  </span>
                </span>
              </span>
              <span className="relative num-ltr text-[17px] font-black tabular-nums text-primary-deep">
                {digits.format(current)} / {digits.format(target)}
              </span>
            </button>
          </div>
        </Card>
      </div>

      <div className="mt-3 flex items-center justify-center gap-3">
        <button type="button" onClick={onPrev} disabled={index === 0} aria-label={t("adhkar.prev")}
          className={`flex h-11 min-w-11 items-center justify-center gap-1 rounded-2xl px-3 text-[11px] font-black transition active:scale-90 ${
            index > 0 ? "bg-surface-2 text-ink hover:bg-gold/20" : "bg-surface-2 text-muted opacity-30"
          }`}>
          <ChevronRight size={17} className="ltr:rotate-180" />
          {t("adhkar.prev")}
        </button>
        <span className="num-ltr min-w-12 text-center text-xs font-black tabular-nums text-muted">
          {digits.format(index + 1)}/{digits.format(total)}
        </span>
        <button type="button" onClick={onNext} disabled={isLast} aria-label={t("adhkar.next")}
          className={`flex h-11 min-w-11 items-center justify-center gap-1 rounded-2xl px-3 text-[11px] font-black transition active:scale-90 ${
            !isLast ? "bg-surface-2 text-ink hover:bg-gold/20" : "bg-surface-2 text-muted opacity-30"
          }`}>
          {t("adhkar.next")}
          <ChevronLeft size={17} className="ltr:rotate-180" />
        </button>
      </div>
    </div>
  );
}
