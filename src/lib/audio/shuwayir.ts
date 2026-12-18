/**
 * Adhkar recordings read by Sheikh Sulaiman bin Muhammad Al-Shuway'ir.
 *
 * The Hisn al-Muslim audiobook is published chapter by chapter, so a card can
 * only play a clip that was cut out of its chapter and checked word by word.
 * Every entry below was cut from the chapter recording and re-transcribed
 * before upload; a dhikr with no entry has no clip and no button.
 *
 * Source: islamhouse.com/ar/audios/2799103 — حصن المسلم، بصوت سليمان بن محمد
 * الشويهي، توزيع مجاني. Clips are hosted on this repository's own release so
 * the app streams small files (48 kbps mono) instead of the 99 MB book.
 */

export const SHUWAYIR_BASE =
  "https://github.com/amr-2155/wardi/releases/download/adhkar-audio-shuwayir/";

export const SHUWAYIR_CREDIT = {
  nameAr: "سليمان بن محمد الشويهي",
  nameEn: "Sulaiman bin Muhammad Al-Shuway'ir",
  source: "islamhouse.com/ar/audios/2799103",
} as const;

/** dhikr id → clip file name, only for the cards that were cut and verified. */
const CLIPS: Record<string, string> = {
  "sleep-bismika": "sleep-bismika.mp3",
  "sleep-aslamtu": "sleep-aslamtu.mp3",
};

export function shuwayirClipUrl(dhikrId: string): string | null {
  const file = CLIPS[dhikrId];
  return file ? SHUWAYIR_BASE + file : null;
}

export function shuwayirClipCount(): number {
  return Object.keys(CLIPS).length;
}
