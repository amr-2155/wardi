"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ACCENTS, applyAccentClass, loadAccent, type AccentId } from "@/lib/accent";
import { useLocale } from "@/lib/locale";

/**
 * The colour switch on Home: one small round button wearing the theme's own
 * colour. A tap opens the row of dots; a long press walks the colours one by
 * one while the finger stays down, and lifting the finger keeps whichever
 * colour the screen is showing at that moment.
 *
 * The palette itself is still `data-palette` on <html> (src/lib/accent.ts), so
 * every screen follows immediately and nothing else had to learn a second
 * colour system. Night mode is not a palette but the dark theme, so its
 * dot asks the caller to flip the theme instead.
 */

const SWATCH: Record<AccentId, string> = {
  rose: "#8c3a55",
  mauve: "#5b4b96",
  olive: "#3c4a29",
};

const NIGHT = "#242d43";
const KEY = "ward:v2:accent:v1";
const HOLD_MS = 320;
const STEP_MS = 200;

export function PaletteSwitcher({
  night,
  onNightToggle,
}: {
  night: boolean;
  onNightToggle: () => void;
}) {
  const { t } = useLocale();
  const [accent, setAccent] = useState<AccentId>("rose");
  const [open, setOpen] = useState(false);
  const accentRef = useRef<AccentId>("rose");
  const holdTimer = useRef<number | null>(null);
  const stepTimer = useRef<number | null>(null);
  const walked = useRef(false);

  useEffect(() => {
    /* Apply the stored palette at boot: nothing else paints it until the
       settings screen mounts, so without this a restart came back rose. */
    const saved = loadAccent();
    accentRef.current = saved;
    setAccent(saved);
    applyAccentClass(saved);
  }, []);

  const preview = useCallback((id: AccentId) => {
    accentRef.current = id;
    setAccent(id);
    applyAccentClass(id);
  }, []);

  const persist = useCallback((id: AccentId) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(id));
    } catch {
      /* private mode: the choice simply will not survive a restart */
    }
  }, []);

  const clearTimers = useCallback(() => {
    if (holdTimer.current !== null) window.clearTimeout(holdTimer.current);
    if (stepTimer.current !== null) window.clearInterval(stepTimer.current);
    holdTimer.current = null;
    stepTimer.current = null;
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const startHold = useCallback(() => {
    walked.current = false;
    clearTimers();
    holdTimer.current = window.setTimeout(() => {
      walked.current = true;
      setOpen(true);
      stepTimer.current = window.setInterval(() => {
        const i = ACCENTS.indexOf(accentRef.current);
        preview(ACCENTS[(i + 1) % ACCENTS.length]);
      }, STEP_MS);
    }, HOLD_MS);
  }, [clearTimers, preview]);

  const endHold = useCallback(() => {
    const wasWalking = walked.current;
    clearTimers();
    if (wasWalking) {
      /* Keep the colour the screen is showing right now. */
      persist(accentRef.current);
      walked.current = false;
    }
  }, [clearTimers, persist]);

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      startHold();
    },
    [startHold]
  );

  const onClick = useCallback(() => {
    /* A long press already did its work; do not also open the row. */
    if (walked.current) {
      walked.current = false;
      return;
    }
    setOpen((v) => !v);
  }, []);

  const choose = useCallback(
    (id: AccentId) => {
      preview(id);
      persist(id);
      setOpen(false);
    },
    [persist, preview]
  );

  const current = night ? NIGHT : SWATCH[accent];

  return (
    <div className="relative flex flex-col items-end gap-2">
      <button
        type="button"
        aria-label={t("settings.palette")}
        aria-expanded={open}
        aria-haspopup="true"
        onPointerDown={onPointerDown}
        onPointerUp={endHold}
        onPointerLeave={endHold}
        onPointerCancel={endHold}
        onClick={onClick}
        className="relative flex h-10 w-10 items-center justify-center rounded-full border border-line-2 bg-surface shadow-[inset_0_1.5px_0_rgba(255,255,255,.65),0_6px_14px_-10px_rgba(0,0,0,.5)] transition active:translate-y-px active:shadow-[inset_0_2px_4px_rgba(0,0,0,.25)]"
        style={{ touchAction: "manipulation" }}
      >
        <span
          aria-hidden
          className="h-6 w-6 rounded-full shadow-[inset_0_-1px_0_rgba(0,0,0,.25),inset_0_1px_0_rgba(255,255,255,.35)]"
          style={{ background: current }}
        />
      </button>

      {open && (
        <div
          role="radiogroup"
          aria-label={t("settings.palette")}
          className="animate-fade-up flex items-center gap-1.5 rounded-full border border-line-2 bg-surface/95 px-2 py-1.5 shadow-[0_14px_26px_-18px_rgba(0,0,0,.6)]"
        >
          {ACCENTS.map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={!night && accent === id}
              aria-label={t(`settings.palette${id.charAt(0).toUpperCase()}${id.slice(1)}`)}
              onClick={() => choose(id)}
              className={`h-7 w-7 rounded-full transition active:scale-95 ${
                !night && accent === id
                  ? "ring-2 ring-offset-2 ring-offset-surface ring-ink/40"
                  : "ring-1 ring-ink/15"
              }`}
              style={{ background: SWATCH[id] }}
            />
          ))}
          <button
            type="button"
            role="radio"
            aria-checked={night}
            aria-label={t("settings.paletteNight")}
            onClick={() => {
              onNightToggle();
              setOpen(false);
            }}
            className={`h-7 w-7 rounded-full transition active:scale-95 ${
              night ? "ring-2 ring-offset-2 ring-offset-surface ring-ink/40" : "ring-1 ring-ink/15"
            }`}
            style={{ background: NIGHT }}
          />
        </div>
      )}
    </div>
  );
}
