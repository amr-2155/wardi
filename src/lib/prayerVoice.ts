/**
 * The spoken prayer alert: a real muezzin's voice, bundled with the app.
 *
 * What this used to be: Android/browser text-to-speech reading an Arabic
 * sentence. That is a synthetic voice, it only ran while the app was open,
 * and it was the thing Amr asked to replace with "صوت شيخ حقيقي".
 *
 * What it is now: `public/audio/alert-sheikh.mp3`, the opening 16 seconds of a
 * CC0 (public domain) adhan recording — the takbir and the shahada in a real
 * muezzin's voice. Same clip the OS notification channel uses, so a locked
 * screen hears the same voice.
 *
 * Source and licence: "Beautiful adhan" by Adam-synagda, Wikimedia Commons,
 * CC0 1.0. See scripts/download-adhan.mjs and the credit in Settings.
 *
 * The synthetic voice is kept only as a last resort: if the clip cannot play
 * (missing asset, blocked audio), the old TTS path still speaks the sentence
 * rather than leaving the reminder silent.
 */

import { isTtsSupported, loadSelectedVoiceName, speakText, stopDhikrSpeech } from "./dhikrTts";
import { t, type Locale } from "./locale";
import { PRAYER_LABELS, type PrayerId } from "./prayer";

/* One clip per prayer (Amr, 29 Dec 2026): the reminder now says which prayer
   is near instead of playing the opening of a general adhan. Same five
   recordings the notification channels use, normalised to one loudness. */
const ALERT_CLIPS: Record<PrayerId, string> = {
  fajr: "/audio/alert-fajr.mp3",
  sunrise: "/audio/alert-sheikh.mp3",
  dhuhr: "/audio/alert-dhuhr.mp3",
  asr: "/audio/alert-asr.mp3",
  maghrib: "/audio/alert-maghrib.mp3",
  isha: "/audio/alert-isha.mp3",
};

/* One element per clip so a second alert for the same prayer restarts rather
   than overlapping, and switching prayer does not reload the previous file. */
const clipAudio = new Map<string, HTMLAudioElement>();

/** The sentence itself lives in locale.ts in both languages (TTS fallback). */
export function prayerVoiceText(prayer: PrayerId, locale: Locale): string {
  return t(locale, "prayer.voiceBody", {
    prayer: t(locale, PRAYER_LABELS[prayer]),
  });
}

/**
 * Play the muezzin clip for `prayer`. Returns false only when nothing at all
 * could be started, so the caller can fall back to the chime.
 * Must be called from a user-visible moment (the app is open), since Android
 * will not let a background page start audio.
 */
export function playPrayerAlert(prayer: PrayerId, locale: Locale): boolean {
  if (typeof window === "undefined") return false;
  try {
    const src = ALERT_CLIPS[prayer] ?? ALERT_CLIPS.fajr;
    let audio = clipAudio.get(src);
    if (!audio) {
      audio = new window.Audio(src);
      audio.preload = "auto";
      clipAudio.set(src, audio);
    }
    /* Pause the others: a reminder for a different prayer must not talk over
       the one already playing. */
    clipAudio.forEach((a) => {
      if (a !== audio) a.pause();
    });
    audio.currentTime = 0;
    audio.volume = 1;
    const started = audio.play();
    if (started && typeof started.catch === "function") {
      started.catch(() => {
        /* Asset missing or autoplay blocked: speak instead, never go silent. */
        if (isTtsSupported()) {
          try {
            speakText(prayerVoiceText(prayer, locale), {
              lang: locale === "ar" ? "ar-SA" : "en-US",
              rate: locale === "ar" ? 0.9 : 0.95,
              voiceName: locale === "ar" ? loadSelectedVoiceName() : null,
            });
          } catch {
            /* engine unavailable */
          }
        }
      });
    }
    return true;
  } catch {
    return false;
  }
}

export function stopPrayerVoice(): void {
  try {
    clipAudio.forEach((a) => a.pause());
  } catch {
    /* element unavailable */
  }
  try {
    stopDhikrSpeech();
  } catch {
    /* engine unavailable */
  }
}
