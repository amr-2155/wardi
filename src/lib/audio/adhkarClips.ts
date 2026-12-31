import { hisnAudioUrl } from "./hisnmuslim";
/**
 * Per-dhikr adhkar recordings (hadith adhkar).
 *
 * The Hisn al-Muslim audiobooks are published per chapter, so a card can only
 * play a clip that was cut out of its chapter and checked word by word. Every
 * entry below was cut from the chapter recording and re-transcribed before it
 * was uploaded; a dhikr with no entry has no clip and therefore no button.
 *
 * Voices:
 * - مشاري راشد العفاسي — أذكار الصباح والمساء (islamhouse.com/ar/audios/92368 و 327603)
 * - سليمان بن محمد الشويهي — حصن المسلم، أذكار النوم (islamhouse.com/ar/audios/2799103)
 * Both are free-distribution recordings from islamhouse.com; clips are hosted
 * on this repository's own releases (48 kbps mono) so the app streams a small
 * file instead of a 20-100 MB book.
 */

export type AdhkarClipReciter = "alafasy" | "shuwayir";

export const ALAFASY_BASE =
  "https://github.com/amr-2155/wardi/releases/download/adhkar-audio-alafasy/";
export const SHUWAYIR_BASE =
  "https://github.com/amr-2155/wardi/releases/download/adhkar-audio-shuwayir/";

export const ADHKAR_CLIP_RECITERS: Record<
  AdhkarClipReciter,
  { nameAr: string; nameEn: string; source: string }
> = {
  alafasy: {
    nameAr: "مشاري راشد العفاسي",
    nameEn: "Mishary Rashid Alafasy",
    source: "islamhouse.com/ar/audios/92368",
  },
  shuwayir: {
    nameAr: "سليمان بن محمد الشويهي",
    nameEn: "Sulaiman bin Muhammad Al-Shuway'ir",
    source: "islamhouse.com/ar/audios/2799103",
  },
};

/** dhikr id → clip, only for the cards that were cut and verified. */
const CLIPS: Record<string, { base: string; file: string; reciter: AdhkarClipReciter }> = {
  "day-bika-asbahna": { base: ALAFASY_BASE, file: "day-bika-asbahna.mp3", reciter: "alafasy" },
  "day-sayyid-istighfar": { base: ALAFASY_BASE, file: "day-sayyid-istighfar.mp3", reciter: "alafasy" },
  "day-ash-hiduka": { base: ALAFASY_BASE, file: "day-ash-hiduka.mp3", reciter: "alafasy" },
  "day-ma-asbaha": { base: ALAFASY_BASE, file: "day-ma-asbaha.mp3", reciter: "alafasy" },
  "day-allahumma-aafini": { base: ALAFASY_BASE, file: "day-allahumma-aafini.mp3", reciter: "alafasy" },
  "day-hasbiyallah": { base: ALAFASY_BASE, file: "day-hasbiyallah.mp3", reciter: "alafasy" },
  "day-bismillah-amn": { base: ALAFASY_BASE, file: "day-bismillah-amn.mp3", reciter: "alafasy" },
  "day-lailaha-x10": { base: ALAFASY_BASE, file: "day-lailaha-x10.mp3", reciter: "alafasy" },
  "day-subhan-adad": { base: ALAFASY_BASE, file: "day-subhan-adad.mp3", reciter: "alafasy" },
  "day-ilman-nafian": { base: ALAFASY_BASE, file: "day-ilman-nafian.mp3", reciter: "alafasy" },
  "day-astaghfiru-100": { base: ALAFASY_BASE, file: "day-astaghfiru-100.mp3", reciter: "alafasy" },
  "day-amsayna": { base: ALAFASY_BASE, file: "day-amsayna.mp3", reciter: "alafasy" },
  "day-amsaytu-ashhiduka": { base: ALAFASY_BASE, file: "day-amsaytu-ashhiduka.mp3", reciter: "alafasy" },
  "day-ma-amsa": { base: ALAFASY_BASE, file: "day-ma-amsa.mp3", reciter: "alafasy" },
  "day-asbahna": { base: SHUWAYIR_BASE, file: "day-asbahna.mp3", reciter: "shuwayir" },
  "day-fatir": { base: SHUWAYIR_BASE, file: "day-fatir.mp3", reciter: "shuwayir" },
  "day-raditu": { base: SHUWAYIR_BASE, file: "day-raditu.mp3", reciter: "shuwayir" },
  "day-fitrah-asbahna": { base: SHUWAYIR_BASE, file: "day-fitrah-asbahna.mp3", reciter: "shuwayir" },
  "day-subhanallah100": { base: SHUWAYIR_BASE, file: "day-subhanallah100.mp3", reciter: "shuwayir" },
  "day-awdhu-kalimat": { base: SHUWAYIR_BASE, file: "day-awdhu-kalimat.mp3", reciter: "shuwayir" },
  "sleep-bismika": { base: SHUWAYIR_BASE, file: "sleep-bismika.mp3", reciter: "shuwayir" },
  "sleep-aslamtu": { base: SHUWAYIR_BASE, file: "sleep-aslamtu.mp3", reciter: "shuwayir" },
};




export function adhkarClip(dhikrId: string): { url: string; reciter: AdhkarClipReciter } | null {
  const c = CLIPS[dhikrId];
  return c ? { url: c.base + c.file, reciter: c.reciter } : null;
}

/** Where a card's own recording lives: the cut clip when one was verified, else
    the published per-dhikr recitation the card's `hisnId` points at. */
export type DhikrAudio = { url: string; kind: "clip" | "hisn" };

export function dhikrAudio(dhikrId: string, hisnId?: number): DhikrAudio | null {
  const clip = adhkarClip(dhikrId);
  if (clip) return { url: clip.url, kind: "clip" };
  if (typeof hisnId === "number" && hisnId > 0) {
    return { url: hisnAudioUrl(hisnId), kind: "hisn" };
  }
  return null;
}

export function adhkarClipCount(): number {
  return Object.keys(CLIPS).length;
}

/* One clip plays at a time. The element lives here rather than in the screen
   because three different moments have to stop it (a page turn, leaving the
   recite screen, the clip ending) and none of them should have to hold a
   reference to a React ref to do it. */
let playing: HTMLAudioElement | null = null;

export function stopAdhkarClip(): void {
  const el = playing;
  playing = null;
  if (!el) return;
  el.pause();
  try {
    el.currentTime = 0;
  } catch {
    /* a stream that has not buffered yet refuses the seek; pausing is enough */
  }
}

/**
 * Start a dhikr's recording. Returns false when the dhikr has no clip or the
 * platform has no Audio (the prerender), so the caller can say so instead of
 * showing a button that silently does nothing.
 */
export function playAdhkarClip(
  url: string,
  onEnd?: () => void,
  onError?: () => void
): boolean {
  if (!url || typeof Audio === "undefined") return false;
  stopAdhkarClip();
  const el = new Audio(url);
  el.preload = "none";
  playing = el;
  el.onended = () => {
    if (playing === el) playing = null;
    onEnd?.();
  };
  el.onerror = () => {
    if (playing === el) playing = null;
    onError?.();
  };
  void el.play().catch(() => {
    if (playing === el) playing = null;
    onError?.();
  });
  return true;
}
