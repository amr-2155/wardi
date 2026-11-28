"use client";

import { Pause, Play, ChevronUp, SkipForward } from "lucide-react";
import { useLocale } from "@/lib/locale";
import { useAudioPlayer } from "@/hooks/useAudioPlayer";
import { formatTime } from "@/hooks/useAudio";

/* Dispatched by the expand button; page.tsx switches to the library tab and
   Library opens its audio sub-section, where the full player lives. */
export const OPEN_AUDIO_EVENT = "wardi-open-audio-player";

/**
 * MiniPlayer — a compact player bar that appears at the bottom of the screen
 * when a track is loaded. It shows surah name, reciter name, play/pause,
 * a progress bar, and a button to expand to the full player.
 *
 * Respects safe-area insets so it never overlaps with BottomNav on mobile.
 */
export function MiniPlayer() {
  const { t } = useLocale();
  const {
    currentSurah,
    currentReciter,
    currentTrack,
    player,
    fullPlayerVisible,
    actions: { play, pause, next },
  } = useAudioPlayer();

  /* Render only when a track is loaded, and hide while the full player is on
     screen so the two never stack. */
  if (!currentTrack || !currentSurah || fullPlayerVisible) return null;

  const progressPct =
    player.duration > 0
      ? (player.currentTime / player.duration) * 100
      : 0;

  const handlePlayPause = () => {
    if (player.isPlaying) {
      void pause();
    } else {
      void play();
    }
  };

  const handleExpand = () => {
    window.dispatchEvent(new CustomEvent(OPEN_AUDIO_EVENT));
  };

  return (
    <div
      className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] z-30 mx-4 flex flex-col gap-1 rounded-2xl border border-line bg-surface/95 p-2.5 shadow-lg backdrop-blur-sm"
      role="region"
      aria-label={t("audio.nowPlaying")}
    >
      {/* Progress bar */}
      <div className="h-1 w-full rounded-full bg-line/30">
        <div
          className="h-full rounded-full bg-gold transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Controls row */}
      <div className="flex items-center justify-between px-1">
        {/* Track info */}
        <div className="flex-1 text-right">
          <p className="text-xs font-black text-ink">
            {currentSurah?.name || ""}
          </p>
          <p className="text-[10px] text-muted">
            {currentReciter?.name || ""}
            {" · "}
            {currentTrack.ayah != null && t("audio.ayahOf", { ayah: currentTrack.ayah, total: currentSurah.ayahCount })}
          </p>
        </div>

        {/* Play / pause */}
        <button
          type="button"
          onClick={handlePlayPause}
          aria-label={player.isPlaying ? t("audio.pause") : t("audio.play")}
          className="flex h-7 w-7 items-center justify-center rounded-xl bg-gold text-primary-deep hover:bg-gold-hover focus:outline-none focus:ring-2 focus:ring-gold"
        >
          {player.isPlaying ? (
            <Pause size={14} />
          ) : (
            <Play size={14} />
          )}
        </button>

        {/* Next surah */}
        <button
          type="button"
          onClick={() => void next()}
          aria-label={t("audio.next")}
          className="rounded-xl p-1 text-ink hover:bg-surface focus:outline-none focus:ring-2 focus:ring-gold"
        >
          <SkipForward size={16} />
        </button>

        {/* Expand button */}
        <button
          type="button"
          onClick={handleExpand}
          aria-label={t("audio.expandPlayer")}
          className="rounded-xl p-1 text-ink hover:bg-surface focus:outline-none focus:ring-2 focus:ring-gold"
        >
          <ChevronUp size={16} />
        </button>
      </div>

      {/* Time */}
      <div className="flex justify-between text-[9px] text-muted">
        <span>{formatTime(player.currentTime)}</span>
        <span>{formatTime(player.duration)}</span>
      </div>
    </div>
  );
}
