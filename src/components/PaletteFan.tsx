"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Palette } from "lucide-react";
import { useAccent, type AccentId } from "@/lib/accent";
import { useLocale } from "@/lib/locale";
import type { WardData } from "@/hooks/useWardData";

/* The four choices the app already has: the three light palettes plus night
   mode, which is the `.dark` class rather than a fourth data-palette. */
type Choice = AccentId | "night";

const CHOICES: { id: Choice; nameKey: string; dot: string; edge: string }[] = [
  { id: "rose", nameKey: "settings.paletteRose", dot: "#8c3a55", edge: "#e0b7bb" },
  { id: "mauve", nameKey: "settings.paletteMauve", dot: "#5b4b96", edge: "#ceddf6" },
  { id: "olive", nameKey: "settings.paletteOlive", dot: "#4c5a33", edge: "#f2e6c4" },
  { id: "charcoal", nameKey: "settings.paletteCharcoal", dot: "#1b1917", edge: "#e8c9a0" },
  { id: "night", nameKey: "settings.paletteNight", dot: "#242d43", edge: "#91a7e5" },
];

/* Dot centres in px from the button centre. `down` is a quarter arc that
   sweeps away from a button sitting in a top corner; `up` is a shallow arc
   above a button anchored to the bottom of the screen. */
const SPREADS = {
  down: [
    [50, 0],
    [96, 8],
    [142, 12],
    [188, 8],
    [234, 0],
  ],
  up: [
    [-184, -2],
    [-92, -18],
    [0, -24],
    [92, -18],
    [184, -2],
  ],
} as const;

/**
 * The palette shortcut: one tap fans the four themes out from the button, a
 * second tap on a dot applies it. The same component is used on the opening
 * screen and on Home so both places offer the identical four choices.
 */
export function PaletteFanButton({
  data,
  spread = "down",
  tone = "surface",
  onOpenChange,
}: {
  data: WardData;
  spread?: keyof typeof SPREADS;
  tone?: "surface" | "onPrimary";
  /* Lets the opening screen hold itself on screen while the fan is open. */
  onOpenChange?: (open: boolean) => void;
}) {
  const [accent, setAccent] = useAccent();
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const current: Choice = data.settings.theme === "dark" ? "night" : accent;

  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const pick = (id: Choice) => {
    if (id === "night") {
      data.applyTheme("dark");
    } else {
      setAccent(id);
      /* A light palette is a light screen: leaving night on would keep the
         dark tokens and hide the choice the reader just made. */
      if (data.settings.theme === "dark") data.applyTheme("light");
    }
    setOpen(false);
  };

  const offsets = SPREADS[spread];
  const buttonTone =
    tone === "onPrimary"
      ? "border-white/25 bg-white/10 text-white shadow-[0_10px_30px_-12px_rgba(0,0,0,0.6)] backdrop-blur"
      : "border-line bg-surface/90 text-gold-strong shadow-sm backdrop-blur-sm";

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={t("settings.palette")}
        aria-expanded={open}
        aria-haspopup="menu"
        className={`relative z-50 flex h-10 w-10 items-center justify-center rounded-2xl border transition active:scale-95 ${buttonTone}`}
      >
        <Palette size={17} strokeWidth={2.2} />
      </button>

      {/* Tapping anywhere else closes the fan without choosing. */}
      {open && (
        <button
          type="button"
          aria-label={t("ui.close")}
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-40 cursor-default bg-transparent"
          tabIndex={-1}
        />
      )}

      <div role="menu" aria-label={t("settings.palette")} className="pointer-events-none absolute inset-0 z-50">
        {CHOICES.map((choice, i) => {
          const [dx, dy] = offsets[i];
          const active = current === choice.id;
          return (
            <button
              key={choice.id}
              type="button"
              role="menuitemradio"
              aria-checked={active}
              aria-label={t(choice.nameKey)}
              onClick={() => pick(choice.id)}
              tabIndex={open ? 0 : -1}
              className={`absolute flex h-9 w-9 items-center justify-center rounded-full border-2 shadow-[0_8px_20px_-8px_rgba(0,0,0,0.45)] transition-all duration-300 ease-out ${
                open ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
              }`}
              style={{
                left: "50%",
                top: "50%",
                background: choice.dot,
                borderColor: active ? choice.edge : "rgba(255,255,255,0.55)",
                transform: open
                  ? `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(1)`
                  : "translate(-50%, -50%) scale(0.4)",
                transitionDelay: `${open ? i * 35 : 0}ms`,
              }}
            >
              {active && <Check size={15} strokeWidth={3} className="text-white drop-shadow" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
