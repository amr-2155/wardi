"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ACCENTS, applyAccentClass, loadAccent, type AccentId } from "@/lib/accent";
import { useLocale } from "@/lib/locale";

/**
 * The colour wheel on Home.
 *
 * One small round button wearing the current colour. A tap opens a real wheel:
 * the four colours sit on a ring around the button, a fixed pointer hangs at
 * the top, and the ring turns. A long press spins the ring on its own (one
 * turn every two seconds, eased, never stepping); dragging the ring with the
 * finger turns it too. The theme changes live as colours pass under the
 * pointer, and lifting the finger snaps the nearest colour to the pointer,
 * applies it and remembers it.
 *
 * The palette itself is still `data-palette` on <html> (src/lib/accent.ts), so
 * every screen follows at once. Night mode is the dark theme, not a palette,
 * so its dot flips the theme instead.
 */

const SWATCH: Record<AccentId, string> = {
  rose: "#8c3a55",
  mauve: "#5b4b96",
  olive: "#3c4a29",
};

const NIGHT = "#242d43";
const KEY = "ward:v2:accent:v1";
const COUNT = ACCENTS.length + 1; // + night
const STEP = 360 / COUNT;
const SPIN_DEG_PER_SEC = 360 / 2; // one turn in two seconds
const HOLD_MS = 200;
const SNAP_MS = 220;

const SIZE = 110; // wheel diameter, px
/* The arcs sit concentric in the plate with an even rim: at 40 they were
   pulled 7.5px toward the middle and the ring read as off-centre inside its
   own frame. */
const RADIUS = 45; // arc centre line
const ARC_W = 15; // arc thickness
const ARC_GAP = 12; // degrees left empty between two colours

/** One arc of the wheel: from `from` degrees clockwise for `sweep` degrees. */
function arcPath(cx: number, cy: number, r: number, from: number, sweep: number): string {
  const at = (deg: number) => {
    const t = (deg * Math.PI) / 180;
    return [cx + r * Math.sin(t), cy - r * Math.cos(t)];
  };
  const [x0, y0] = at(from);
  const [x1, y1] = at(from + sweep);
  return `M ${x0} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y1}`;
}

type Theme = "dark" | "light";

export function PaletteSwitcher({
  night,
  onTheme,
  onOpenChange,
}: {
  night: boolean;
  onTheme: (theme: Theme) => void;
  /** Lets Home open a gap under the title while the wheel is out, so the
   *  wheel never covers the next-prayer card. */
  onOpenChange?: (open: boolean) => void;
}) {
  const { t } = useLocale();
  const [accent, setAccent] = useState<AccentId>("rose");
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);

  const setOpenState = useCallback(
    (next: boolean) => {
      openRef.current = next;
      setOpen(next);
      onOpenChange?.(next);
    },
    [onOpenChange]
  );
  const [active, setActive] = useState(0);

  const ringRef = useRef<HTMLDivElement | null>(null);
  const angleRef = useRef(0);
  const accentRef = useRef<AccentId>("rose");
  const activeRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const holdRef = useRef<number | null>(null);
  const lastTsRef = useRef(0);
  const modeRef = useRef<"idle" | "spin" | "drag" | "snap">("idle");
  const dragRef = useRef<{ startAngle: number; base: number } | null>(null);
  const movedRef = useRef(false);

  const paint = useCallback((deg: number) => {
    angleRef.current = deg;
    if (ringRef.current) ringRef.current.style.transform = `rotate(${deg}deg)`;
  }, []);

  /** Which dot is under the pointer for this ring angle. */
  const indexAt = useCallback((deg: number) => {
    const raw = Math.round(((360 - deg) % 360) / STEP);
    return ((raw % COUNT) + COUNT) % COUNT;
  }, []);

  const applyIndex = useCallback((i: number) => {
    if (i === activeRef.current) return;
    activeRef.current = i;
    setActive(i);
    /* Night is committed on release, never mid-spin: flipping the whole app to
       dark each time the ring sweeps past it would read as a flash. */
    if (i === COUNT - 1) return;
    const id = ACCENTS[i];
    accentRef.current = id;
    applyAccentClass(id);
    setAccent(id);
  }, []);

  const persist = useCallback((i: number) => {
    if (i === COUNT - 1) {
      onTheme("dark");
      return;
    }
    onTheme("light");
    const id = ACCENTS[i];
    try {
      localStorage.setItem(KEY, JSON.stringify(id));
    } catch {
      /* private mode: the choice will not survive a restart */
    }
  }, [onTheme]);

  const stop = useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (holdRef.current !== null) window.clearTimeout(holdRef.current);
    holdRef.current = null;
    modeRef.current = "idle";
  }, []);

  /** Smoothly settle the nearest colour under the pointer, then keep it. */
  const snapAndCommit = useCallback(() => {
    const target = indexAt(angleRef.current);
    const want = -target * STEP;
    let delta = ((want - angleRef.current) % 360 + 540) % 360 - 180;
    const from = angleRef.current;
    const start = performance.now();
    modeRef.current = "snap";
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / SNAP_MS);
      const eased = 1 - Math.pow(1 - k, 3);
      paint(from + delta * eased);
      if (k < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
        modeRef.current = "idle";
        applyIndex(target);
        persist(target);
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [applyIndex, indexAt, paint, persist]);

  const spin = useCallback(() => {
    modeRef.current = "spin";
    lastTsRef.current = performance.now();
    const tick = (now: number) => {
      if (modeRef.current !== "spin") return;
      const dt = Math.min(64, now - lastTsRef.current);
      lastTsRef.current = now;
      paint(angleRef.current + (SPIN_DEG_PER_SEC * dt) / 1000);
      applyIndex(indexAt(angleRef.current));
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [applyIndex, indexAt, paint]);

  useEffect(() => {
    const saved = loadAccent();
    accentRef.current = saved;
    setAccent(saved);
    applyAccentClass(saved);
    const i = ACCENTS.indexOf(saved);
    if (i >= 0) {
      activeRef.current = i;
      setActive(i);
      paint(-i * STEP);
    }
  }, [paint]);

  useEffect(() => stop, [stop]);

  /* ── the button ─────────────────────────────────────────────────────── */
  const onButtonDown = useCallback(() => {
    movedRef.current = false;
    if (holdRef.current !== null) window.clearTimeout(holdRef.current);
    holdRef.current = window.setTimeout(() => {
      holdRef.current = null;
      if (!openRef.current) setOpenState(true);
      spin();
    }, HOLD_MS);
  }, [setOpenState, spin]);

  const onButtonUp = useCallback(() => {
    const wasSpinning = modeRef.current === "spin";
    if (holdRef.current !== null) {
      window.clearTimeout(holdRef.current);
      holdRef.current = null;
    }
    if (wasSpinning) {
      snapAndCommit();
      return true;
    }
    return false;
  }, [snapAndCommit]);

  const onButtonClick = useCallback(() => {
    if (modeRef.current === "spin" || modeRef.current === "snap") return;
    setOpenState(!openRef.current);
  }, [setOpenState]);

  /* ── dragging the ring ──────────────────────────────────────────────── */
  const angleFromPointer = useCallback((event: React.PointerEvent) => {
    const el = ringRef.current?.parentElement;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    const dx = event.clientX - (r.left + r.width / 2);
    const dy = event.clientY - (r.top + r.height / 2);
    return (Math.atan2(dx, -dy) * 180) / Math.PI;
  }, []);

  const onWheelDown = useCallback(
    (event: React.PointerEvent) => {
      if (modeRef.current === "snap") return;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      dragRef.current = { startAngle: angleFromPointer(event), base: angleRef.current };
      modeRef.current = "drag";
      (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    },
    [angleFromPointer]
  );

  const onWheelMove = useCallback(
    (event: React.PointerEvent) => {
      if (modeRef.current !== "drag" || !dragRef.current) return;
      let delta = angleFromPointer(event) - dragRef.current.startAngle;
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      if (Math.abs(delta) > 4) movedRef.current = true;
      paint(dragRef.current.base + delta);
      applyIndex(indexAt(angleRef.current));
    },
    [angleFromPointer, applyIndex, indexAt, paint]
  );

  const onWheelUp = useCallback(() => {
    if (modeRef.current !== "drag") return;
    snapAndCommit();
  }, [snapAndCommit]);

  const current = night ? NIGHT : SWATCH[accent];

  return (
    /* The button sits a little inside the screen edge so the wheel around it
       fits: a 176px ring centred on a button 40px from the edge would be cut
       off by the viewport. */
    <div className="relative flex flex-col items-end">
      <button
        type="button"
        aria-label={t("settings.palette")}
        aria-expanded={open}
        aria-haspopup="true"
        onPointerDown={onButtonDown}
        onPointerUp={() => {
          onButtonUp();
        }}
        onPointerLeave={() => {
          onButtonUp();
        }}
        onPointerCancel={() => {
          onButtonUp();
        }}
        onClick={onButtonClick}
        className="relative z-50 flex h-10 w-10 items-center justify-center rounded-full border border-line-2 bg-surface shadow-[inset_0_1.5px_0_rgba(255,255,255,.7),0_8px_16px_-10px_rgba(0,0,0,.55)] transition active:translate-y-px active:shadow-[inset_0_2px_5px_rgba(0,0,0,.28)]"
        style={{ touchAction: "manipulation" }}
      >
        <span
          aria-hidden
          className="h-6 w-6 rounded-full shadow-[inset_0_-1px_0_rgba(0,0,0,.28),inset_0_1px_0_rgba(255,255,255,.35)]"
          style={{ background: current }}
        />
      </button>

      {open && (
        <div
          role="group"
          aria-label={t("settings.palette")}
          className="animate-fade-up absolute z-40 touch-none select-none"
          style={{
            width: SIZE,
            height: SIZE,
            /* centred on the button, then nudged inside the screen edge: the
               button sits 40px in, so a ring centred on it lost its last
               pixels off the left side of the phone. */
            left: 20 - SIZE / 2 + 12,
            /* hangs just under the button so the whole ring and its pointer
               stay on screen: the header sits too close to the top edge for a
               152px ring to be centred on it. */
            top: 40,
          }}
          onPointerDown={onWheelDown}
          onPointerMove={onWheelMove}
          onPointerUp={onWheelUp}
          onPointerCancel={onWheelUp}
        >
          {/* the pressed groove the wheel turns in — opaque, so the ornament
              printed behind the header never shows through the ring */}
          <div className="absolute inset-0 rounded-full border border-line-2 bg-surface shadow-[inset_0_3px_7px_rgba(0,0,0,.18),inset_0_-1px_0_rgba(255,255,255,.7),0_18px_30px_-22px_rgba(0,0,0,.7)]" />
          {/* the fixed pointer at the top */}
          <div
            aria-hidden
            className="absolute left-1/2 top-1 h-0 w-0 -translate-x-1/2"
            style={{
              borderLeft: "6px solid transparent",
              borderRight: "6px solid transparent",
              borderTop: "9px solid var(--ink)",
              opacity: 0.55,
            }}
          />
          <div
            ref={ringRef}
            className="absolute inset-0"
            style={{ transform: `rotate(${angleRef.current}deg)`, willChange: "transform" }}
          >
            {/* The wheel itself: four colour arcs on one ring, one per theme.
                Drawn as SVG strokes so the ring reads as a continuous colour
                band rather than a row of separate swatches, and so the gap
                between colours stays even while it turns. The ring draws
                itself in from empty when it appears. */}
            <svg
              aria-hidden
              width={SIZE}
              height={SIZE}
              viewBox={`0 0 ${SIZE} ${SIZE}`}
              className="absolute inset-0"
            >
              {[...ACCENTS.map((id) => SWATCH[id]), NIGHT].map((colour, i) => {
                const arc = arcPath(SIZE / 2, SIZE / 2, RADIUS, i * STEP, STEP - ARC_GAP);
                const on = active === i;
                return (
                  <g key={colour}>
                    {on && (
                      <path
                        d={arc}
                        fill="none"
                        stroke="var(--ink)"
                        strokeWidth={ARC_W + 5}
                        strokeLinecap="round"
                        opacity={0.55}
                      />
                    )}
                    <path
                      d={arc}
                      pathLength={1}
                      fill="none"
                      stroke={colour}
                      strokeWidth={ARC_W}
                      strokeLinecap="round"
                      className="wheel-arc"
                      style={{ animationDelay: `${i * 40}ms` }}
                    />
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      )}
    </div>
  );
}
