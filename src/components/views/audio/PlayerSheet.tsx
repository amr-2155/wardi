"use client";

import { X } from "lucide-react";
import { useLocale } from "@/lib/locale";
import { AudioPlayer } from "./AudioPlayer";

/**
 * PlayerSheet — the full player, opened from the listening bar.
 *
 * The player card itself (speed, repeat, sleep timer, volume, seek) already
 * existed but was only reachable by walking into the Library's audio list.
 * The bar's expand button now opens it here, over whatever screen is showing.
 */
export function PlayerSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, locale } = useLocale();
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={t("audio.nowPlaying")}
      onClick={onClose}
    >
      <div
        className="animate-sheet-up w-full max-w-3xl rounded-t-3xl border-t border-line/70 bg-surface px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4"
        onClick={(e) => e.stopPropagation()}
        dir={locale === "ar" ? "rtl" : "ltr"}
      >
        <div className="mb-2 flex items-center justify-between gap-3">
          <p className="text-base font-black">{t("audio.nowPlaying")}</p>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("ui.close")}
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface text-muted ring-1 ring-line transition active:scale-95"
          >
            <X size={16} />
          </button>
        </div>
        <AudioPlayer />
      </div>
    </div>
  );
}
