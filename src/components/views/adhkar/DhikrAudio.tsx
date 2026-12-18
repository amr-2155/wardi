"use client";

import { Loader2, Pause, Play } from "lucide-react";
import { useState } from "react";
import type { DhikrItem } from "@/data/adhkar";
import {
  adhkarReciters,
  canPlayDhikr,
  loadAdhkarReciter,
  saveAdhkarReciter,
  toggleDhikrAudio,
  useAdhkarAudio,
} from "@/lib/adhkarAudio";
import { useLocale } from "@/lib/locale";
import { ADHKAR_CLIP_RECITERS, adhkarClip } from "@/lib/audio/adhkarClips";

/**
 * The adhkar player.
 *
 * `full` is the recite page: the reciter picker (Quran cards only) and the
 * play/pause control, with a plain sentence saying what is happening.
 * `compact` is the small control on each card in the list, where the reciter
 * name would crowd the dhikr itself.
 *
 * Every recording is a real recitation: a Quran verse read by the chosen
 * Quran.com reciter, or the dhikr's own Hisn al-Muslim recording. A card with
 * no verified recording has no control at all — there is no machine fallback.
 *
 * The state comes from a single module-level player, so a card and the recite
 * page can never both claim to be playing, and only one recording is audible.
 */
export function DhikrAudio({
  item,
  variant = "full",
  repeat = false,
}: {
  item: DhikrItem;
  variant?: "full" | "compact";
  /** Loop the recording and report each finished recitation, so the counter
   *  on the recite screen can move with the voice. */
  repeat?: boolean;
}) {
  const { locale, t } = useLocale();
  const audio = useAdhkarAudio();
  const [reciter, setReciter] = useState(() => loadAdhkarReciter());

  /* No verified recording: no button, not even a dead one. */
  if (!canPlayDhikr(item)) return null;

  const mine = audio.dhikrId === item.id;
  const status = mine ? audio.status : "idle";
  /* Which source this card plays from — the live state if it owns the player,
     otherwise straight from the card's own references. */
  const clip = adhkarClip(item.id);
  const source = mine && audio.source
    ? audio.source
    : clip
      ? clip.reciter
      : (item.audio ?? []).length > 0
        ? "quran"
        : "hisn";
  const clipName =
    source === "alafasy"
      ? ADHKAR_CLIP_RECITERS.alafasy.nameAr
      : source === "shuwayir"
        ? ADHKAR_CLIP_RECITERS.shuwayir.nameAr
        : t("adhkar.audioReciterHisn");

  const label =
    status === "playing"
      ? t("adhkar.audioPause")
      : status === "paused"
        ? t("adhkar.audioResume")
        : t("adhkar.audioPlay");

  /* The player bar: one clear play/pause circle, the dhikr that is playing,
     a thin progress line, and the voice underneath. No pill, no dead chrome. */
  const name = (item.title ?? item.text.split(/\s+/).slice(0, 7).join(" ")).trim();
  const pct = mine && audio.duration > 0 ? Math.min(100, (audio.position / audio.duration) * 100) : 0;
  const clock = (seconds: number) => {
    const s = Math.max(0, Math.floor(seconds));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  };
  const timeLabel =
    mine && audio.duration > 0 ? clock(audio.position) + " / " + clock(audio.duration) : "";

  const playButton = (
    <button
      type="button"
      onClick={() => toggleDhikrAudio(item, repeat)}
      aria-label={label}
      aria-pressed={status === "playing"}
      className={"flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition active:scale-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary " +
        (status === "playing"
          ? "bg-gold text-primary-deep shadow-[0_10px_22px_-12px_var(--gold)]"
          : "bg-gold-soft text-gold-strong hover:bg-gold hover:text-primary-deep")}
    >
      {status === "loading" ? (
        <Loader2 size={18} className="animate-spin" />
      ) : status === "playing" ? (
        <Pause size={18} strokeWidth={2.6} />
      ) : (
        <Play size={18} strokeWidth={2.6} className="ms-0.5" />
      )}
    </button>
  );

  if (variant === "compact") {
    return (
      <span className="inline-flex">
        {playButton}
        <span className="sr-only" aria-live="polite">
          {statusText(status, audio.error, t)}
        </span>
      </span>
    );
  }

  /* Which voice this card credits: the clip's own reciter, or the Quran picker. */
  const activeReciter =
    source === "quran"
      ? mine && audio.reciterId
        ? adhkarReciters(locale).find((r) => r.id === audio.reciterId)?.name ?? ""
        : adhkarReciters(locale).find((r) => r.id === reciter)?.name ?? ""
      : clipName;

  return (
    <div className="mt-3 rounded-2xl border border-line bg-surface px-3 py-2.5">
      <div className="flex items-center gap-3">
        {playButton}
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <p className="min-w-0 flex-1 truncate text-[12px] font-black text-ink">{name}</p>
            {timeLabel && (
              <span className="num-ltr shrink-0 text-[10px] font-bold tabular-nums text-muted">
                {timeLabel}
              </span>
            )}
          </div>
          <div
            className="mt-1.5 h-[3px] w-full overflow-hidden rounded-full bg-surface-2"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(pct)}
            aria-label={t("adhkar.audioPlaying")}
          >
            <div
              className="h-full rounded-full bg-gradient-to-l from-gold to-gold-strong transition-[width] duration-200 ease-linear"
              style={{ width: pct + "%" }}
            />
          </div>
          <p className="mt-1 truncate text-[10px] font-bold text-muted" aria-live="polite">
            {statusText(status, audio.error, t)}
            {activeReciter ? " · " + activeReciter : ""}
          </p>
        </div>
      </div>

      {source === "quran" && (
        <div className="mt-2 flex items-center gap-2">
          <label
            htmlFor={"reciter-" + item.id}
            className="shrink-0 text-[11px] font-bold text-muted"
          >
            {t("adhkar.audioReciterLabel")}
          </label>
          <select
            id={"reciter-" + item.id}
            value={reciter}
            onChange={(event) => {
              saveAdhkarReciter(event.target.value);
              setReciter(event.target.value as typeof reciter);
            }}
            className="h-8 min-w-[8.5rem] flex-1 rounded-xl bg-surface-2 px-2 text-xs font-bold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {adhkarReciters(locale).map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {item.audioNote && (
        <p className="mt-2 text-[10px] leading-5 text-muted">{item.audioNote}</p>
      )}

      <p className="mt-1 text-[10px] text-muted">
        {source === "quran"
          ? t("adhkar.audioCredit")
          : source === "alafasy"
            ? t("adhkar.audioCreditAlafasy")
            : t("adhkar.audioCreditShuwayir")}
      </p>
    </div>
  );
}

function statusText(
  status: string,
  error: string | null,
  t: (key: string) => string
): string {
  if (status === "error") {
    return error === "offline" ? t("adhkar.audioOffline") : t("adhkar.audioFailed");
  }
  if (status === "loading") return t("adhkar.audioLoading");
  if (status === "playing") return t("adhkar.audioPlaying");
  if (status === "paused") return t("adhkar.audioPaused");
  return "";
}
