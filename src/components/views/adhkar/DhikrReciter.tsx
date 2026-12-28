"use client";

import {
  Check,
  ChevronLeft,
  ChevronRight,
  Play,
  Square,
  X,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TouchEvent as ReactTouchEvent } from "react";
import { Card } from "@/components/ui";
import { ProgressRing } from "@/components/ProgressRing";
import type { DhikrItem } from "@/data/adhkar";
import { loadDhikrFeedback, playCompletionFeedback, playDhikrTapFeedback } from "@/lib/dhikrFeedback";
import { useLocale } from "@/lib/locale";
import { resolveSwipeNav } from "@/lib/swipeNav";
import { VersesMushaf } from "@/components/views/adhkar/VersesMushaf";
import { DhikrCardRhythm, type CardRhythm } from "@/components/views/adhkar/DhikrCardRhythm";

/* The smallest type size the card accepts before it starts tightening its
   leading instead of shrinking further, and the absolute floor for a dhikr
   longer than any frame (the last two verses of al-Baqarah). */
const FIT_MIN = 0.78;
const FIT_FLOOR = 0.4;

/**
 * The recite screen: one dhikr per page, a tasbih ring for the repetitions,
 * and explicit page navigation.
 *
 * Counting rules (pinned by scripts/test-adhkar.mjs):
 * - one tap = one repetition, so a 100x dhikr stays on screen for 100 taps;
 * - every repetition gets the soft tick;
 * - the LAST repetition gets the distinct resolution tone + the vibration,
 *   which is the only channel that still reaches a reader looking away;
 * - the session ends only after the last page's last repetition.
 */
export function DhikrReciter({
  title,
  items,
  startIndex = 0,
  countOf,
  onIncrement,
  onExit,
}: {
  title: string;
  items: DhikrItem[];
  /* Where the session opens. The caller passes the first dhikr still owed today
     so a resumed session continues instead of replaying what is already done. */
  startIndex?: number;
  /* Reads the persisted count, so the counter survives a remount and the card
     list and the reciter can never disagree about what is done. */
  countOf: (item: DhikrItem) => number;
  /* One tap = one repetition. Persistence belongs to the caller: it owns the
     counts state, so writing to the store from here left every count on screen
     stale until a remount. */
  onIncrement: (item: DhikrItem) => void;
  onExit: () => void;
}) {
  const { locale, t } = useLocale();
  const [index, setIndex] = useState(
    Math.min(Math.max(0, startIndex), Math.max(0, items.length - 1))
  );
  const [leaving, setLeaving] = useState(false);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [finished, setFinished] = useState(false);
  /* A short "lit" window so the Done button visibly brightens on press even
     when the tap is faster than the finger can see. */
  const [pressed, setPressed] = useState(false);
  const timerRef = useRef<number | null>(null);
  const pressRef = useRef<number | null>(null);

  const digits = useMemo(
    () => new Intl.NumberFormat(locale === "ar" ? "ar-EG" : "en"),
    [locale]
  );

  /* Which of the three proposed card compositions to render, if any. Read once
     from the URL so the screen can be compared without a build flag. */
  const rhythm = useMemo<CardRhythm | null>(() => {
    if (typeof window === "undefined") return null;
    const raw = new URLSearchParams(window.location.search).get("card");
    return raw === "dense" || raw === "roomy" ? raw : null;
  }, []);

  /* The count pair, drawn as three cells in an LTR flex row. Arabic-Indic
     digits are "Arabic number" characters, so a pair separated by a spaced
     slash inside an RTL paragraph was laid out right-to-left and "0 / 1" read
     as "1 / 0". Cell order in an LTR flex row cannot flip. */
  const fraction = (a: string, b: string) => (
    <span dir="ltr" className="inline-flex items-baseline gap-1 tabular-nums">
      <span>{a}</span>
      <span aria-hidden className="opacity-50">
        /
      </span>
      <span>{b}</span>
    </span>
  );

  const item = items[index];

  const isLast = index === items.length - 1;

  const target = item?.count ?? 1;
  const current = item ? Math.min(countOf(item), target) : 0;
  const remaining = target - current;
  /* True when this dhikr is still owed. A multi-count dhikr stays on screen
     until its last repetition, so the session is a real tasbih counter instead
     of one tap satisfying 100 at once. */
  const stillOwed = remaining > 0;

  /** Move to another page without counting anything. */
  const go = useCallback(
    (delta: 1 | -1) => {
      if (leaving) return;
      const next = index + delta;
      if (next < 0 || next >= items.length) return;
      /* The next page is a different dhikr: a recording from this one must not
         keep talking over it. */
      setDirection(delta);
      setLeaving(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setLeaving(false);
        setIndex(next);
      }, 240);
    },
    [index, items.length, leaving]
  );

  const lightUp = useCallback(() => {
    setPressed(true);
    if (pressRef.current !== null) window.clearTimeout(pressRef.current);
    pressRef.current = window.setTimeout(() => {
      pressRef.current = null;
      setPressed(false);
    }, 320);
  }, []);

  const advance = useCallback(() => {
    if (leaving || !item) return;
    const prefs = loadDhikrFeedback();
    onIncrement(item);
    /* Every repetition gets a tick; the last one gets the distinct resolution
       and the vibration. Checked BEFORE the re-render, while `remaining` still
       describes the tap that just happened. */
    if (remaining <= 1) playCompletionFeedback(prefs);
    else playDhikrTapFeedback(prefs);
    /* Still repetitions left: stay on this dhikr. */
    if (remaining > 1) return;
    if (isLast) {
      setFinished(true);
      return;
    }
    /* A little longer than a page flip so the final tone is not cut off. */
    setDirection(1);
    setLeaving(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setLeaving(false);
      setIndex((i) => i + 1);
    }, 420);
  }, [item, isLast, leaving, onIncrement, remaining]);

  /* Clear both timers on unmount: a page-flip timer that fires after the
     reciter is gone would call setState on an unmounted tree. */
  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (pressRef.current !== null) window.clearTimeout(pressRef.current);
    },
    []
  );

  /* Swipe to change page, RTL book order: swipe left = the next page, swipe
     right = the page before. The rules (tap guard, vertical-scroll guard,
     Android gesture edges) live in the pure module so they are testable and
     the buttons below use the same `go()`. */
  const touchRef = useRef<{ x: number; y: number; id: number } | null>(null);
  const onTouchStart = (e: ReactTouchEvent) => {
    /* A second finger must not turn the first finger's drag into a page turn. */
    if (e.touches.length !== 1) {
      touchRef.current = null;
      return;
    }
    const touch = e.touches[0];
    touchRef.current = { x: touch.clientX, y: touch.clientY, id: touch.identifier };
  };
  const onTouchEnd = (e: ReactTouchEvent) => {
    const start = touchRef.current;
    touchRef.current = null;
    if (!start) return;
    const touch = Array.from(e.changedTouches).find((t) => t.identifier === start.id);
    if (!touch) return;
    const direction = resolveSwipeNav({
      dx: touch.clientX - start.x,
      dy: touch.clientY - start.y,
      startX: start.x,
      viewportWidth: typeof window === "undefined" ? 0 : window.innerWidth,
    });
    if (direction === "next") go(1);
    else if (direction === "prev") go(-1);
  };
  const onTouchCancel = () => {
    touchRef.current = null;
  };

  /* Fit the text to the card. The card never scrolls: a long dhikr is scaled
     down until all of it shows, a short one stays at full size. Two levers,
     in the order a reader would accept them: the type shrinks, but only down
     to a size that is still readable; then the leading and the gaps tighten;
     only after that may the type go below that floor. The scale is applied
     straight to the element (no state), so a page turn never flashes an
     unscaled frame. */
  const fitBodyRef = useRef<HTMLDivElement | null>(null);
  const fitInnerRef = useRef<HTMLDivElement | null>(null);
  const fitText = useCallback(() => {
    const box = fitBodyRef.current;
    const inner = fitInnerRef.current;
    if (!box || !inner) return;
    const room = box.getBoundingClientRect().height;
    if (!room) return;
    const fits = (z: number) => {
      inner.style.zoom = String(z);
      return inner.getBoundingClientRect().height <= room + 0.5;
    };
    /* Largest scale in [lo, hi] that fits, leaving the element at that scale.
       Null means even `lo` overflows. */
    const fitWithin = (lo: number, hi: number): number | null => {
      if (fits(hi)) return hi;
      if (!fits(lo)) {
        inner.style.zoom = String(lo);
        return null;
      }
      let best = lo;
      for (let i = 0; i < 10; i++) {
        const mid = (best + hi) / 2;
        if (fits(mid)) best = mid;
        else hi = mid;
      }
      inner.style.zoom = String(best);
      return best;
    };
    inner.classList.remove("dhikr-fit-tight");
    inner.style.zoom = "1";
    if (fits(1)) return;
    if (fitWithin(FIT_MIN, 1) !== null) return;
    inner.classList.add("dhikr-fit-tight");
    if (fitWithin(FIT_MIN, 1) !== null) return;
    fitWithin(FIT_FLOOR, FIT_MIN);
  }, []);
  const fitKey = `${item?.id ?? ""}|${stillOwed ? 1 : 0}|${target}|${locale}`;
  /* The note and the source keep a fixed height in every card, so the card
     shape never depends on how long the narration is. A note that does not fit
     is set smaller — 14 → 13 → 12 — and only then allowed a third line. It is
     never cut with an ellipsis: the words of a hadith are not decoration. */
  const noteRef = useRef<HTMLParagraphElement | null>(null);
  const sourceRef = useRef<HTMLParagraphElement | null>(null);
  const fitSecondary = useCallback(() => {
    const fit = (el: HTMLParagraphElement | null, sizes: number[], ratio: number, lines: number) => {
      if (!el) return;
      for (const s of sizes) {
        el.style.fontSize = `${s}px`;
        if (el.scrollHeight <= s * ratio * lines + 0.5) return;
      }
    };
    fit(noteRef.current, [14, 13, 12], 1.6, 2);
    fit(sourceRef.current, [13, 12, 11], 1.6, 1);
  }, []);
  useLayoutEffect(() => {
    fitText();
    fitSecondary();
    const box = fitBodyRef.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      fitSecondary();
      fitText();
    });
    ro.observe(box);
    if (typeof document !== "undefined" && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        fitSecondary();
        fitText();
      });
    }
    return () => ro.disconnect();
  }, [fitText, fitSecondary, fitKey, finished]);

  if (finished) {
    return <DoneScreen title={title} onExit={onExit} />;
  }

  /* The card must exist: `index` is clamped into range, and an empty list is
     guarded by the caller, but rendering `item.id` on undefined would throw. */
  if (!item) return null;

  /* Design lab: `?card=1|2|3` renders one of the three proposed compositions
     instead of the current card, so they can be compared on the real screen.
     Temporary — it goes away once the reader picks one. */
  if (rhythm) {
    return (
      <DhikrCardRhythm
        rhythm={rhythm}
        item={item}
        title={title}
        index={index}
        total={items.length}
        current={current}
        target={target}
        remaining={remaining}
        stillOwed={stillOwed}
        digits={digits}
        progress={((index + 1) / items.length) * 100}
        onDone={() => {
          lightUp();
          advance();
        }}
        onPrev={() => go(-1)}
        onNext={() => go(1)}
        onExit={onExit}
      />
    );
  }

  /* Off-by-one: the old expression showed (n-1)/n on the final card and never
     reached 100%, while the counter beside it read n/n. */
  const pct = ((index + 1) / items.length) * 100;
  /* Named, not a bare "2 / 27": the ward bar below counts only the cards that
     have a recording, so two numbers with different denominators must not look
     like the same thing. */
  const counter = t("adhkar.pageCounter", {
    i: digits.format(index + 1),
    n: digits.format(items.length),
  });

  return (
    <div className="fixed inset-0 z-40 mx-auto flex w-full max-w-lg flex-col bg-[var(--bg)] px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] animate-fade-up">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onExit}
          aria-label={t("adhkar.exit")}
          className="flex h-10 w-10 items-center justify-center rounded-2xl bg-surface-2 text-muted transition active:scale-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <X size={17} />
        </button>
        <span className="min-w-0 flex-1 truncate text-center text-xs font-black text-muted">{title}</span>
        <span className="num-ltr text-xs font-black tabular-nums text-muted">{counter}</span>
      </div>

      {/* progress */}
      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
        <div
          className="h-full rounded-full bg-gradient-to-l from-gold to-gold-strong transition-[width] duration-300 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>

      {/* page card — one fixed frame for every dhikr, so the screen never
          changes size when the reader moves to a longer or shorter text. Long
          adhkar are scaled to fit the frame, never scrolled. */}
      <div className="relative mt-3 flex min-h-0 flex-1 flex-col [perspective:1200px]">
        <div
          key={item.id}
          className={`flex min-h-0 flex-1 flex-col ${
            leaving
              ? direction === 1
                ? "animate-dhikr-leave"
                : "animate-dhikr-leave-rev"
              : "animate-dhikr-arrive"
          }`}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
          onTouchCancel={onTouchCancel}
          /* Native vertical scrolling stays alive; the handler above only
             decides page turns. Without this the browser may claim the gesture
             for scrolling before touchend ever runs. */
          style={{ touchAction: "pan-y" }}
        >
          <Card
            className={`
              dhikr-card flex min-h-0 flex-1 flex-col overflow-hidden p-0
              ${item.type === "quran" ? "bg-gold-soft/40" : ""}
            `}
          >
            <div className="flex shrink-0 flex-wrap items-center gap-1.5 px-[var(--card-pad)] pt-5">
              <span className="card-badge bg-gold-soft/70 text-gold-strong/90">
                {item.type === "quran" ? t("adhkar.quran") : t("adhkar.sunnah")}
              </span>
              {/* The fraction is built from the two numbers directly, not from
                  the translated "{{current}} / {{total}}" template, and drawn
                  as an LTR row so the pair cannot flip in RTL. */}
              <span className="card-badge bg-surface-2/70 text-muted">
                {fraction(digits.format(current), digits.format(target))}
              </span>
              {item.type !== "quran" && (
                <span className="card-badge ms-auto bg-gold-soft/70 text-gold-strong/90">
                  {t(`adhkar.authenticity.${item.authenticity}`)}
                </span>
              )}
            </div>
            <div className="card-rule mx-[var(--card-pad)] mt-3 shrink-0" aria-hidden />

            {/* The body never scrolls: it is scaled to fit the fixed frame, so
                the whole dhikr — text, note, source and grade — is on screen
                at once. Short adhkar are centred, so every page shares the
                same shape. */}
            <div ref={fitBodyRef} className="flex min-h-0 flex-1 flex-col justify-center overflow-hidden">
              <div ref={fitInnerRef} className="flex shrink-0 flex-col justify-center px-[var(--card-pad)] pb-4 pt-3">
                {/* The same counter line in every card: how many are done
                    out of the target, and what is left. A ring sitting at zero
                    read as a broken circle, so the progress is a filled bar. */}
                {/* One line, not three: the chip above already carries the
                    count, so this only says how much is left. The extra
                    fraction and the bar it sat on were a third copy of the
                    same number and ate the room the words need. */}
                <div className="dhikr-lead mb-3 flex shrink-0 items-center justify-center">
                  <span className="text-[14px] font-bold text-muted">
                    {stillOwed
                      ? t("adhkar.remaining", { n: digits.format(remaining) }).replace(/\u0651|\u064D/g, "")
                      : t("adhkar.done")}
                  </span>
                </div>

                {item.title && (
                  <p className="card-title dhikr-lead mb-3 text-center">
                    {item.title}
                  </p>
                )}

                {item.type === "quran" ? (
                  <VersesMushaf text={item.text} source={item.source} noAyahMark={item.noAyahMark} />
                ) : (
                  <p className="break-words whitespace-pre-line text-ink text-dhikr">
                    {item.text}
                  </p>
                )}

                {target > 1 && !stillOwed && (
                  <div className="mt-4 flex flex-col items-center">
                    <p className="text-xs font-bold text-muted">{t("adhkar.doneToday")}</p>
                  </div>
                )}

                <div className="card-rule shrink-0" aria-hidden />

                {item.note && (
                  <div className="dhikr-gap mt-3" style={{ minHeight: 42 }}>
                    <p ref={noteRef} className="card-note break-words">
                      {item.note}
                    </p>
                  </div>
                )}

                <div className="dhikr-gap mt-2" style={{ minHeight: 19 }}>
                  <p ref={sourceRef} className="card-source break-words">
                    {locale === "ar"
                      ? /* Arabic-Indic digits live at U+0660..U+0669; deriving them from the
       code point keeps this file free of Arabic string literals. */
                      item.source.replace(/[0-9]/g, (d) => String.fromCharCode(0x0660 + Number(d)))
                      : item.source}
                  </p>
                </div>
              </div>
            </div>
          </Card>
        </div>
      </div>




      {/* Done button: muted until pressed, then it lights up. The `pressed`
          window keeps that glow visible for ~0.3s after a quick tap. */}
      <button
        type="button"
        onClick={() => {
          lightUp();
          advance();
        }}
        onPointerDown={lightUp}
        className={`
          mx-auto mt-2 flex h-10 w-36 items-center justify-center gap-1.5 text-[13px] font-bold
          rounded-3xl border transition-[transform,background-color,box-shadow,color] duration-200
          active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary
          ${
            pressed
              ? "border-gold bg-gold text-primary-deep shadow-[0_16px_34px_-14px_var(--gold)]"
              : "border-gold/25 bg-gold-soft/60 text-gold-strong/75 shadow-none"
          }
        `}
      >
        <Check size={18} strokeWidth={3} />
        {isLast && !stillOwed ? t("adhkar.finish") : t("adhkar.done")}
      </button>

      {/* Page controls: forward even if the dhikr is unfinished, and back to
          re-read. RTL shows "previous" on the right, like a book. */}
      <div className="mt-3 flex items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => go(-1)}
          disabled={index === 0}
          aria-label={t("adhkar.prev")}
          className={`flex h-11 min-w-11 items-center justify-center gap-1 rounded-2xl px-3 text-[11px] font-black transition active:scale-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
            index > 0
              ? "bg-surface-2 text-ink hover:bg-gold/20"
              : "bg-surface-2 text-muted opacity-30"
          }`}
        >
          <ChevronRight size={17} className="ltr:rotate-180" />
          {t("adhkar.prev")}
        </button>
        <span className="num-ltr min-w-12 text-center text-xs font-black tabular-nums text-muted">
          {digits.format(index + 1)}/{digits.format(items.length)}
        </span>
        <button
          type="button"
          onClick={() => go(1)}
          disabled={isLast}
          aria-label={t("adhkar.next")}
          className={`flex h-11 min-w-11 items-center justify-center gap-1 rounded-2xl px-3 text-[11px] font-black transition active:scale-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
            !isLast
              ? "bg-surface-2 text-ink hover:bg-gold/20"
              : "bg-surface-2 text-muted opacity-30"
          }`}
        >
          {t("adhkar.next")}
          <ChevronLeft size={17} className="ltr:rotate-180" />
        </button>
      </div>
    </div>
  );
}

function DoneScreen({ title, onExit }: { title: string; onExit: () => void }) {
  const { t } = useLocale();
  return (
    <div className="mt-10 flex flex-col items-center text-center animate-scale-in">
      <ProgressRing
        percent={100}
        size={112}
        stroke={8}
        animated
        label={
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-gold text-primary-deep shadow-[0_10px_24px_-10px_var(--gold)]">
            <Check size={34} strokeWidth={3} />
          </span>
        }
      />
      <h2 className="mt-6 text-2xl font-black text-ink">{title}</h2>
      <p className="mt-2 text-lg font-black text-gold-strong">{t("adhkar.sessionDone")}</p>
      <p className="mt-3 max-w-64 text-sm font-bold leading-7 text-muted">
        {t("adhkar.sessionDoneHint")}
      </p>
      <button
        type="button"
        onClick={onExit}
        className="mt-8 flex h-13 items-center justify-center gap-1.5 rounded-3xl bg-gold px-7 text-sm font-black text-primary-deep shadow-[0_8px_20px_-10px_var(--gold)] transition active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <ChevronRight size={16} />
        {t("adhkar.backToList")}
      </button>
    </div>
  );
}
