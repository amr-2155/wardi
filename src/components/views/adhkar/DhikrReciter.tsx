"use client";

import {
  AArrowDown,
  AArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Play,
  Square,
  Volume2,
  Type,
  X,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TouchEvent as ReactTouchEvent } from "react";
import { Card } from "@/components/ui";
import { ProgressRing } from "@/components/ProgressRing";
import type { DhikrItem } from "@/data/adhkar";
import { dhikrAudio, playAdhkarClip, stopAdhkarClip } from "@/lib/audio/adhkarClips";
import { loadDhikrFeedback, playCompletionFeedback, playDhikrTapFeedback } from "@/lib/dhikrFeedback";
import {
  DHIKR_FONTS,
  DHIKR_SCALES,
  fontStack,
  loadAdhkarType,
  saveAdhkarType,
  stepScale,
  type AdhkarType,
} from "@/lib/adhkarType";
import { useLocale } from "@/lib/locale";
import { resolveSwipeNav } from "@/lib/swipeNav";
import { VersesMushaf } from "@/components/views/adhkar/VersesMushaf";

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

  /* Reading type (Amr, 29 Dec 2026). Read once, in the initializer: the recite
     screen only ever mounts after a tap, so there is no server frame for a
     stored choice to disagree with, and the first paint is already the reader's
     size instead of the default flashing for a frame. The guard keeps the
     prerender (and any test that renders this outside a browser) working. */
  const [dhikrType, setDhikrType] = useState<AdhkarType>(() =>
    typeof window === "undefined" ? { scale: 1, font: "quran" } : loadAdhkarType()
  );

  /* The face button opens the list instead of cycling it (Amr, 29 Dec 2026):
     twenty faces is past what a cycle can show, and the sheet can draw each
     one on the dhikr being read rather than on a line of filler text. Tapping a
     row applies it straight away; the sheet stays open so several can be tried,
     and the confirm button closes it. */
  const [fontSheet, setFontSheet] = useState(false);
  const sheetListRef = useRef<HTMLDivElement | null>(null);

  /* Twenty faces are taller than the sheet, so opening it always landed on the
     first row: a reader whose face is near the bottom had to hunt for it every
     time. Centring the current one on open is the whole fix. */
  useEffect(() => {
    if (!fontSheet) return;
    const list = sheetListRef.current;
    if (!list) return;
    const row = list.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!row) return;
    list.scrollTop = Math.max(0, row.offsetTop - list.clientHeight / 2 + row.offsetHeight / 2);
  }, [fontSheet]);

  const applyType = useCallback((next: AdhkarType) => {
    setDhikrType(next);
    saveAdhkarType(next);
  }, []);

  const atSmallest = dhikrType.scale <= DHIKR_SCALES[0];
  const atLargest = dhikrType.scale >= DHIKR_SCALES[DHIKR_SCALES.length - 1];
  const fontLabelKey =
    (DHIKR_FONTS.find((f) => f.id === dhikrType.font) ?? DHIKR_FONTS[0]).labelKey;

  /* Latin digits in both locales: the app reads its numbers in English
     everywhere else (home, ward, progress), and Arabic-Indic digits here made
     the dhikr counter the only screen that disagreed. */
  const digits = useMemo(() => new Intl.NumberFormat("en-US"), []);


  /* The count pair, drawn as three cells in an LTR flex row: a pair separated
     by a spaced slash inside an RTL paragraph was laid out right-to-left and
     "0 / 1" read as "1 / 0". Cell order in an LTR flex row cannot flip. */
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

  /* The dhikr's own recording, when one was cut and verified. A button is
     drawn only for a clip that exists: a play control that finds nothing is
     worse than no control at all. */
  const clip = useMemo(() => (item ? dhikrAudio(item.id, item.hisnId) : null), [item]);
  /* Keyed to the card it belongs to, so turning the page starts from idle
     without an effect that writes state on every turn. */
  const [clipUi, setClipUi] = useState<{
    id: string | null;
    state: "idle" | "playing" | "failed";
  }>({ id: null, state: "idle" });
  const clipState = clipUi.id === item?.id ? clipUi.state : "idle";
  const setClip = useCallback(
    (state: "idle" | "playing" | "failed") =>
      setClipUi({ id: item?.id ?? null, state }),
    [item?.id]
  );
  /* A page turn, an exit, or the screen closing must never leave a recording
     running under the next dhikr. */
  useEffect(() => stopAdhkarClip, [item?.id]);
  const toggleClip = useCallback(() => {
    if (!clip || !item) return;
    if (clipState === "playing") {
      stopAdhkarClip();
      setClip("idle");
      return;
    }
    setClip("playing");
    const started = playAdhkarClip(
      clip.url,
      () => setClip("idle"),
      () => setClip("failed")
    );
    if (!started) setClip("failed");
  }, [clip, clipState, item, setClip]);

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
  const fitKey = `${item?.id ?? ""}|${stillOwed ? 1 : 0}|${target}|${locale}|${dhikrType.scale}|${dhikrType.font}`;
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

  /* Off-by-one: the old expression showed (n-1)/n on the final card and never
     reached 100%, while the counter beside it read n/n. */
  const pct = ((index + 1) / items.length) * 100;
  /* Named, not a bare "2 / 27": the ward bar below counts only the cards that
     have a recording, so two numbers with different denominators must not look
     like the same thing. */
  /* One line of the dhikr itself, for the face list. A sample string would let
     a face look fine in the sheet and fail on a shadda in the text. */
  const fontSample = (item.text || "").replace(/\s+/g, " ").trim().slice(0, 46);

  const counter = t("adhkar.pageCounter", {
    i: digits.format(index + 1),
    n: digits.format(items.length),
  });

  return (
    <div
      className="fixed inset-0 z-40 mx-auto flex w-full max-w-lg flex-col bg-[var(--bg)] px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] animate-fade-up"
      style={
        {
          "--dhikr-scale": String(dhikrType.scale),
          "--dhikr-family": fontStack(dhikrType.font),
        } as React.CSSProperties
      }
    >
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

      {/* Reading type: three icon buttons in one slim pill (Amr, 29 Dec
          2026: icons only, no name written on the strip). The words of the
          dhikr are untouched — only their size and face. */}
      <div className="relative mt-2 flex items-center">
        <div className="inline-flex items-center gap-0.5 rounded-full bg-surface-2/70 p-0.5">
          <button
            type="button"
            onClick={() => applyType({ ...dhikrType, scale: stepScale(dhikrType.scale, -1) })}
            disabled={atSmallest}
            aria-label={t("adhkar.typeSmaller")}
            className={`flex h-8 w-8 items-center justify-center rounded-full transition active:scale-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
              atSmallest ? "text-muted opacity-30" : "text-ink hover:bg-gold/20"
            }`}
          >
            <AArrowDown size={16} strokeWidth={2.4} />
          </button>
          <button
            type="button"
            onClick={() => applyType({ ...dhikrType, scale: stepScale(dhikrType.scale, 1) })}
            disabled={atLargest}
            aria-label={t("adhkar.typeLarger")}
            className={`flex h-8 w-8 items-center justify-center rounded-full transition active:scale-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
              atLargest ? "text-muted opacity-30" : "text-ink hover:bg-gold/20"
            }`}
          >
            <AArrowUp size={16} strokeWidth={2.4} />
          </button>
          <button
            type="button"
            onClick={() => setFontSheet(true)}
            aria-label={`${t("adhkar.typeFont")}: ${t(fontLabelKey)}`}
            className="flex h-8 w-8 items-center justify-center rounded-full text-muted transition active:scale-90 hover:bg-gold/20 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <Type size={16} strokeWidth={2.4} />
          </button>
        </div>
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
              {/* The grade describes the narration, so it sits with the other
                  chips and the source line keeps its own words alone, with no
                  dash after them (Amr, 31 Dec). */}
              {item.type !== "quran" && (
                <span className="card-badge bg-gold-soft/70 text-gold-strong/90">
                  {t(`adhkar.authenticity.${item.authenticity}`)}
                </span>
              )}
              {/* The recording of this dhikr, streamed from the release that
                  holds the verified clips. Only cards with a clip get it. */}
              {clip && (
                <button
                  type="button"
                  onClick={toggleClip}
                  disabled={clipState === "failed"}
                  aria-label={
                    clipState === "playing" ? t("adhkar.listenStop") : t("adhkar.listen")
                  }
                  className={`card-badge flex items-center gap-1 transition active:scale-95 ${
                    clipState === "playing"
                      ? "bg-gold text-primary-deep"
                      : clipState === "failed"
                        ? "bg-surface-2/70 text-muted opacity-60"
                        : "bg-surface-2/70 text-muted"
                  }`}
                >
                  {clipState === "playing" ? (
                    <Square size={11} strokeWidth={3} />
                  ) : (
                    <Volume2 size={12} strokeWidth={2.6} />
                  )}
                  {clipState === "failed"
                    ? t("adhkar.listenFailed")
                    : clipState === "playing"
                      ? t("adhkar.listenStop")
                      : t("adhkar.listen")}
                </button>
              )}
            </div>
            <div className="card-rule mx-[var(--card-pad)] mt-3 shrink-0" aria-hidden />

            {/* One centred block between the two rules (Amr, 28 Dec): the
                title and the words sit together in the middle of whatever the
                header and the foot leave, so a short dhikr is not stranded at
                the top with a hole above it. The old «remaining» line went
                with it — the chip above already carries the count, and when the
                dhikr was finished it printed a second "Done" right above the
                button that says the same thing. */}
            <div
              ref={fitBodyRef}
              className="flex min-h-0 flex-1 flex-col justify-center overflow-hidden px-[var(--card-pad)] py-3"
            >
              <div ref={fitInnerRef} className="flex shrink-0 flex-col justify-center">
                {item.title && (
                  <p className="card-title mb-3 text-center">{item.title}</p>
                )}

                {item.type === "quran" ? (
                  <VersesMushaf text={item.text} source={item.source} noAyahMark={item.noAyahMark} />
                ) : (
                  <p className="break-words whitespace-pre-line text-ink text-dhikr">
                    {item.text}
                  </p>
                )}

              </div>
            </div>

              <div className="shrink-0 px-[var(--card-pad)] pb-4">
                <div className="card-rule dhikr-rule-strong shrink-0" aria-hidden />

                {item.note && (
                  <div className="dhikr-gap mt-3" style={{ minHeight: 42 }}>
                    <p ref={noteRef} className="card-note break-words">
                      {item.note}
                    </p>
                  </div>
                )}

                <div className="dhikr-gap mt-2" style={{ minHeight: 19 }}>
                  <p ref={sourceRef} className="card-source break-words text-center">
                    {/* Every number in the app reads in Latin digits, the
                        hadith citations inside the Arabic quotation included
                        (Amr, 2 Jan 2027). The dataset already holds them in
                        Latin digits, so the source line is printed as is. */}
                    {/* Latin digits in an RTL paragraph reorder around the
                        colon and the hyphen, so a citation printed
                        "(2:285-286)" read "(286-285:2)". LRI/PDI isolates the
                        parenthetical and keeps it in its own direction. */}
                    {item.source.replace(/\(([^)]+)\)/g, "\u2066($1)\u2069")}
                  </p>
                </div>
              </div>
          </Card>
        </div>
      </div>




      {/* Done is the bar under the card (Amr, 28 Dec): the card's own width
          and corner radius, the app's primary colour, and a gold fill that
          counts up from the right. The pale pill it replaces read as switched
          off, and a thumb reaching for it lost the place in the text. */}
      <button
        type="button"
        onClick={() => {
          lightUp();
          advance();
        }}
        onPointerDown={lightUp}
        aria-label={isLast && !stillOwed ? t("adhkar.finish") : t("adhkar.done")}
        className={`relative mt-3 flex h-16 w-full shrink-0 items-center justify-center overflow-hidden rounded-3xl border border-gold/35 bg-primary px-5 transition active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
          pressed ? "brightness-110" : ""
        }`}
        style={{
          boxShadow: "0 16px 28px -22px color-mix(in oklab, var(--ink) 72%, transparent)",
        }}
      >
        <span
          aria-hidden
          className="absolute inset-y-0 start-0 transition-[width] duration-300 ease-out"
          style={{
            width: `${Math.min(100, Math.max(0, (current / Math.max(1, target)) * 100))}%`,
            background:
              "linear-gradient(to left, var(--gold-strong), color-mix(in oklab, var(--gold-strong) 82%, var(--primary)))",
            boxShadow: "inset -2px 0 0 0 color-mix(in oklab, var(--gold) 45%, transparent)",
          }}
        />
        <span className="relative flex items-center gap-2 text-[18px] font-black text-white">
          <Check size={20} strokeWidth={3} />
          {isLast && !stillOwed ? t("adhkar.finish") : t("adhkar.done")}
        </span>
        {/* The count pair goes through the same helper the header chip uses.
            "0 / 1" inside an RTL paragraph splits into two number runs around
            the spaces and renders as "1 / 0" — the direction property on the
            span is not enough; the dir attribute on a wrapper is. */}
        <span className="absolute start-5 text-[18px] font-black text-white">
          {fraction(digits.format(current), digits.format(target))}
        </span>
      </button>

      {/* Page controls: forward even if the dhikr is unfinished, and back to
          re-read. RTL shows "previous" on the right, like a book. */}
      <div className="mt-3 flex items-center justify-center gap-3">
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
      </div>

      {/* The face list. Each row draws the dhikr being read — not a sample
          string — in the face it offers, so the choice is made by eye. */}
      {fontSheet && (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-end"
          role="dialog"
          aria-modal="true"
          aria-label={t("adhkar.typeFont")}
        >
          <button
            type="button"
            aria-label={t("adhkar.exit")}
            onClick={() => setFontSheet(false)}
            className="absolute inset-0 bg-black/55 animate-fade-in"
          />
          <div className="relative flex max-h-[74%] flex-col rounded-t-3xl border-t border-line bg-[var(--bg)] shadow-[0_-18px_40px_-24px_var(--ink)] animate-fade-up">
            <div className="flex shrink-0 items-center justify-between gap-3 px-5 pb-1 pt-4">
              <span className="text-[13px] font-black text-ink">{t("adhkar.typeFont")}</span>
              <button
                type="button"
                onClick={() => setFontSheet(false)}
                className="rounded-full bg-surface-2 px-4 py-1.5 text-[12px] font-black text-ink transition active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                {t("adhkar.done")}
              </button>
            </div>
            <div
              ref={sheetListRef}
              className="min-h-0 flex-1 overflow-y-auto px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-1"
            >
              {DHIKR_FONTS.map((face) => {
                const selected = face.id === dhikrType.font;
                return (
                  <button
                    key={face.id}
                    type="button"
                    onClick={() => applyType({ ...dhikrType, font: face.id })}
                    aria-pressed={selected}
                    className={`mb-1 flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-start transition ${
                      selected ? "bg-gold/20" : "hover:bg-surface-2/70"
                    }`}
                  >
                    <span className="w-[4.6rem] shrink-0 text-[10.5px] font-black leading-4 text-muted">
                      {t(face.labelKey)}
                    </span>
                    <span
                      className="min-w-0 flex-1 truncate text-[17px] text-ink"
                      style={{ fontFamily: face.stack }}
                    >
                      {fontSample}
                    </span>
                    <span className="w-4 shrink-0">
                      {selected && <Check size={15} strokeWidth={3} className="text-gold-strong" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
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
