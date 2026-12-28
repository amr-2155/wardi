"use client";

import { useEffect, useState } from "react";
import { Sheet } from "@/components/ui";
import { useLocale } from "@/lib/locale";
import {
  createVerseCardUrl,
  lastShareError,
  shareVerseCard,
  type VerseCardSize,
} from "@/lib/shareCard";

/** How long a preview may take before the sheet stops waiting for it. */
const PREVIEW_TIMEOUT_MS = 4000;

/**
 * Pick the shape of the shared verse image.
 *
 * Two shapes, because the two are used for different things: a 9:16 story for
 * Instagram/WhatsApp status, and a 1:1 square for a post. The card itself is
 * drawn on a canvas in the palette the app is showing at that moment, so the
 * image matches the screen it came from.
 *
 * Every wait in here is bounded. The sheet used to open, show both shapes and
 * then sit on its generating label with no card and no error: the preview draw
 * and the share both awaited promises that never settled on an Android WebView.
 * Now a preview that misses its budget leaves a plain box, and a share that
 * cannot produce an image says so and keeps the sheet open instead of closing
 * on a silent text share.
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
  const [settled, setSettled] = useState<Partial<Record<VerseCardSize, boolean>>>({});
  const [error, setError] = useState<string | null>(null);

  /* Draw both cards once when the sheet opens, so each option shows the real
     image it will share rather than an empty placeholder box. */
  useEffect(() => {
    if (!open || !text) return;
    let alive = true;
    const theme = document.documentElement.classList.contains("dark") ? "dark" : "light";
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (const size of ["story", "square"] as VerseCardSize[]) {
      const draw = createVerseCardUrl({ text, reference, appName: t("app.name"), size, theme });
      const guard = new Promise<null>((resolve) => {
        timers.push(setTimeout(() => resolve(null), PREVIEW_TIMEOUT_MS));
      });
      void Promise.race([draw, guard])
        .then((url) => {
          if (!alive) return;
          if (url) setPreviews((prev) => ({ ...prev, [size]: url }));
          setSettled((prev) => ({ ...prev, [size]: true }));
        })
        .catch(() => {
          if (alive) setSettled((prev) => ({ ...prev, [size]: true }));
        });
    }
    return () => {
      alive = false;
      timers.forEach(clearTimeout);
    };
  }, [open, text, reference, t]);

  const pick = async (size: VerseCardSize) => {
    if (busy) return;
    setBusy(size);
    setError(null);
    try {
      const outcome = await shareVerseCard(
        {
          text,
          reference,
          appName: t("app.name"),
          size,
          theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
        },
        onFallback
      );
      if (outcome === "text") {
        const reason = lastShareError();
        if (reason) {
          /* The image never reached the chooser. Say so, and keep the sheet up
             so the reader can try the other shape instead of losing the tap. */
          setError(`${t("share.failed")} (${reason})`);
          return;
        }
      }
      onClose();
    } finally {
      setBusy(null);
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
                className={`${shape.box} rounded-lg border-2 border-gold-strong/50 bg-surface-2 ${
                  settled[shape.size] ? "" : "animate-pulse"
                }`}
              />
            )}
            <span className="text-xs font-black">{shape.label}</span>
            <span className="text-[10px] leading-4 text-muted">
              {busy === shape.size ? t("share.generating") : shape.hint}
            </span>
          </button>
        ))}
      </div>
      {error && (
        <p className="mt-4 rounded-xl border border-line bg-surface-2 px-3 py-2 text-center text-[11px] leading-5 text-muted">
          {error}
        </p>
      )}
    </Sheet>
  );
}
