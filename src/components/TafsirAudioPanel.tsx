"use client";

import {
  Download,
  Headphones,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Square,
  Trash2,
} from "lucide-react";
import { SURAH_DATA } from "@/lib/audio/quran-com";
import { formatMb, useTafsirAudio } from "@/lib/tafsirAudio";
import { useLocale } from "@/lib/locale";

/* Audio tafsir for a surah: Al-Khulasa from Tafsir al-Tabari, from mp3quran.net.
   Downloaded on demand into the app's private storage (never bundled), played
   by a foreground service so it continues with the screen off. */
export function TafsirAudioPanel({ surah }: { surah: number }) {
  const { t } = useLocale();
  const name = SURAH_DATA[surah - 1]?.name ?? String(surah);
  const title = t("quran.tafsirAudioNotifTitle", { name });
  const a = useTafsirAudio(surah, title);
  const active = a.play.state === "playing" || a.play.state === "paused";
  const btn =
    "flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-3 text-xs font-black transition active:scale-95";
  const pct =
    a.total > 0 ? Math.min(100, Math.round((a.bytes / a.total) * 100)) : 0;
  return (
    <div
      className="rounded-2xl border border-line bg-surface p-3.5"
      data-tafsir-audio
    >
      <div className="flex items-center gap-3">
        <span
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
          style={{
            background:
              "linear-gradient(145deg, var(--color-gold, #c9a24a), var(--color-gold-strong, #8a6a1f))",
          }}
          data-tafsir-icon
        >
          <Headphones size={20} strokeWidth={2.2} />
        </span>
        <span className="text-xs font-black">
          {t("quran.tafsirAudioTitle")}
        </span>
      </div>

      {a.phase === "checking" && <div className="mt-3 h-11" />}

      {(a.phase === "idle" || a.phase === "error") && (
        <div className="mt-3 flex flex-col gap-2">
          {a.phase === "error" && (
            <p
              className="text-center text-[11px] font-bold text-danger"
              data-tafsir-error
            >
              {t("quran.tafsirAudioFailed")}
            </p>
          )}
          <button
            type="button"
            onClick={() => void a.download()}
            className={btn}
            data-tafsir-download
          >
            <Download size={16} />
            {t("quran.tafsirAudioDownload", { mb: formatMb(a.total) })}
          </button>
        </div>
      )}

      {a.phase === "downloading" && (
        <div className="mt-3 flex flex-col gap-2" data-tafsir-progress>
          <div className="h-2.5 overflow-hidden rounded-full bg-line/60">
            <div
              className="h-full rounded-full bg-gold-strong transition-[width]"
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="text-center text-[11px] font-bold text-muted">
            {t("quran.tafsirAudioDownloading", {
              done: formatMb(a.bytes),
              total: formatMb(a.total),
            })}{" "}
            · {pct}%
          </p>
          <button type="button" onClick={() => void a.cancel()} className={btn}>
            {t("quran.tafsirAudioCancel")}
          </button>
        </div>
      )}

      {a.phase === "ready" && (
        <div className="mt-3 flex flex-col gap-2">
          {!active ? (
            <button
              type="button"
              onClick={() => void a.start()}
              className={btn}
              data-tafsir-play
            >
              <Play size={16} />
              {t("quran.tafsirAudioPlay")}
            </button>
          ) : (
            <div className="flex flex-col gap-2" data-tafsir-controls>
              {a.play.count > 1 && (
                <p className="text-center text-[11px] font-bold text-muted">
                  {t("quran.tafsirAudioPart", {
                    n: a.play.index + 1,
                    count: a.play.count,
                  })}
                </p>
              )}
              <div className="grid grid-cols-4 gap-2">
                <button
                  type="button"
                  aria-label={t("quran.tafsirAudioPrev")}
                  onClick={() => void a.control("prev")}
                  className={btn}
                >
                  <SkipForward size={16} />
                </button>
                <button
                  type="button"
                  aria-label={
                    a.play.state === "playing"
                      ? t("quran.tafsirAudioPause")
                      : t("quran.tafsirAudioPlay")
                  }
                  onClick={() =>
                    void a.control(
                      a.play.state === "playing" ? "pause" : "resume",
                    )
                  }
                  className={btn}
                >
                  {a.play.state === "playing" ? (
                    <Pause size={16} />
                  ) : (
                    <Play size={16} />
                  )}
                </button>
                <button
                  type="button"
                  aria-label={t("quran.tafsirAudioNext")}
                  onClick={() => void a.control("next")}
                  className={btn}
                >
                  <SkipBack size={16} />
                </button>
                <button
                  type="button"
                  aria-label={t("quran.tafsirAudioStop")}
                  onClick={() => void a.control("stop")}
                  className={btn}
                >
                  <Square size={16} />
                </button>
              </div>
              <p className="text-center text-[10px] font-bold text-muted">
                {t("quran.tafsirAudioBackground")}
              </p>
            </div>
          )}
          <button
            type="button"
            onClick={() => void a.remove()}
            className={btn}
            data-tafsir-delete
          >
            <Trash2 size={16} />
            {t("quran.tafsirAudioDelete", { mb: formatMb(a.bytes || a.total) })}
          </button>
        </div>
      )}

      {a.gap && (
        <p className="mt-2 text-center text-[10px] font-bold text-muted">
          {t("quran.tafsirAudioGap", { range: a.gap })}
        </p>
      )}
      <p className="mt-2 text-center text-[10px] font-bold text-muted">
        {t("quran.tafsirAudioSource")}
      </p>
    </div>
  );
}
