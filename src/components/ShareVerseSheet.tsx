"use client";

import { useEffect, useState } from "react";
import { Sheet } from "@/components/ui";
import { useLocale } from "@/lib/locale";
import { createVerseCardUrl, shareVerseCard, type VerseCardSize } from "@/lib/shareCard";

/**
 * Pick the shape of the shared verse image.
 *
 * Two shapes, because the two are used for different things: a 9:16 story for
 * Instagram/WhatsApp status, and a 1:1 square for a post. The card itself is
 * drawn on a canvas in the palette the app is showing at that moment, so the
 * image matches the screen it came from.
 */
export function ShareVerseSheet({
  open,
  onClose,
  text,
  reference,
  onFallback,
}: {
  open: boolean;
  onClose: () => void;
  /** Uthmani verse text, exactly as shown on the screen. */
  text: string;
  /** Surah name and ayah number, already formatted. */
  reference: string;
  /** Text share, used when the platform cannot share a file. */
  onFallback: () => Promise<void>;
}) {
  const { t } = useLocale();
  const [busy, setBusy] = useState<VerseCardSize | null>(null);
  const [previews, setPreviews] = useState<Partial<Record<VerseCardSize, string>>>({});

  /* Draw both cards once when the sheet opens, so each option shows the real
     image it will share rather than an empty placeholder box. */
  useEffect(() => {
    if (!open || !text) return;
    let alive = true;
    const theme = document.documentElement.classList.contains("dark") ? "dark" : "light";
    for (const size of ["story", "square"] as VerseCardSize[]) {
      void createVerseCardUrl({ text, reference, appName: t("app.name"), size, theme }).then(
        (url) => {
          if (alive && url) setPreviews((prev) => ({ ...prev, [size]: url }));
        }
      );
    }
    return () => {
      alive = false;
    };
  }, [open, text, reference, t]);

  const pick = async (size: VerseCardSize) => {
    if (busy) return;
    setBusy(size);
    try {
      await shareVerseCard(
        {
          text,
          reference,
          appName: t("app.name"),
          size,
          theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
        },
        onFallback
      );
    } finally {
      setBusy(null);
      onClose();
    }
  };

  const shapes: { size: VerseCardSize; label: string; hint: string; box: string }[] = [
    { size: "story", label: t("share.story"), hint: t("share.storyHint"), box: "h-24 w-[54px]" },
    { size: "square", label: t("share.square"), hint: t("share.squareHint"), box: "h-24 w-24" },
  ];

  return (
    <Sheet open={open} onClose={onClose} title={t("share.title")}>
      <p className="mb-4 text-center text-[11px] leading-5 text-muted">{t("share.subtitle")}</p>
      <div className="grid grid-cols-2 gap-3">
        {shapes.map((shape) => (
          <button
            key={shape.size}
            type="button"
            onClick={() => void pick(shape.size)}
            disabled={busy !== null}
            className="felt-card flex flex-col items-center gap-2 rounded-2xl px-3 py-4 transition active:translate-y-px disabled:opacity-60"
          >
            {previews[shape.size] ? (
              // eslint-disable-next-line @next/next/no-img-element -- a canvas data URL, not a remote asset
              <img
                src={previews[shape.size]}
                alt=""
                className={`${shape.box} rounded-lg border border-line object-cover shadow-sm`}
              />
            ) : (
              <span
                aria-hidden
                className={`${shape.box} animate-pulse rounded-lg border-2 border-gold-strong/50 bg-surface-2`}
              />
            )}
            <span className="text-xs font-black">{shape.label}</span>
            <span className="text-[10px] leading-4 text-muted">
              {busy === shape.size ? t("share.generating") : shape.hint}
            </span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}
