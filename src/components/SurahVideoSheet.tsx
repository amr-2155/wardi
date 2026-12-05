"use client";

import { ExternalLink, X } from "lucide-react";
import { useRef, useState } from "react";
import { useDialogA11y } from "@/hooks/useDialogA11y";
import { videoForSurah, watchUrl } from "@/data/surahVideos";
import type { SurahVideo } from "@/data/surahVideos";
import { openExternal } from "@/lib/externalLink";
import { useLocale } from "@/lib/locale";
import { TafsirAudioPanel } from "@/components/TafsirAudioPanel";
import { tafsirAudioAvailable } from "@/lib/tafsirAudio";

/* The two ways to follow a surah explanation: open the video in the YouTube
   app, or (Amr, 1.5.24) listen to the downloaded audio tafsir. The in-app
   YouTube player was removed on his request. Nothing from YouTube is
   downloaded, copied or re-hosted. */
export function SurahVideoSheet({
  video,
  onClose,
}: {
  video: NonNullable<ReturnType<typeof videoForSurah>>;
  onClose: () => void;
}) {
  const { t } = useLocale();
  const ref = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useDialogA11y(true, onClose, ref);
  const openBtn = (
    <button
      type="button"
      onClick={() => {
        setFailed(false);
        void openExternal(watchUrl(video)).then((ok) => {
          if (ok) onClose();
          else setFailed(true);
        });
      }}
      className="flex w-full items-center gap-3 rounded-2xl border border-line bg-surface p-3.5 text-start font-black transition active:scale-[0.98]"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#ff0000]/10 text-[#ff0000]">
        <ExternalLink size={18} />
      </span>
      <span className="text-xs">{t("quran.videoOpenYoutube")}</span>
    </button>
  );
  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label={t("quran.surahVideo")}
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/55"
      onClick={onClose}
      data-surah-video-sheet
    >
      <div
        className="w-full max-w-3xl rounded-t-3xl border-t border-line/70 bg-surface px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="text-sm font-black text-ink">{t("quran.surahVideo")}</p>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("ui.close")}
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-surface text-muted ring-1 ring-line transition active:scale-95"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex flex-col gap-2">
          {openBtn}

          {tafsirAudioAvailable(video.surah) && (
            <TafsirAudioPanel surah={video.surah} />
          )}
          {failed && (
            <p className="text-center text-[11px] font-bold text-danger">
              {t("quran.videoFailed")}
            </p>
          )}
        </div>
        <p className="mt-2 truncate text-center text-[10px] font-bold text-muted">
          {t("quran.videoBy", { channel: video.channel, views: video.views })}
        </p>
      </div>
    </div>
  );
}
