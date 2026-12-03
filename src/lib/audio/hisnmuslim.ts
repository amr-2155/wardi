/**
 * Hisn al-Muslim audio (حصن المسلم من أذكار الكتاب والسنة).
 *
 * The hadith adhkar have no per-verse recordings to look up, so they play the
 * per-dhikr recitation published with the book. Every entry in the book's API
 * carries its own mp3 — one file per dhikr, e.g.
 *
 *   https://www.hisnmuslim.com/api/ar/husn_ar.json   → chapters
 *   https://www.hisnmuslim.com/api/ar/{chapter}.json → the dhikr + "AUDIO"
 *   https://www.hisnmuslim.com/audio/ar/{id}.mp3     → that dhikr, recited
 *
 * Identity of the reciter is NOT guessed: the mp3s carry ID3 tags, and every
 * file checked names the reader in `TPE1` ("قراءة الأخ حمد الدريهم") with the
 * album `TPE2` = "حصن المسلم". The dataset only attaches an id after the
 * recording's words have been matched to the card's (see `hisnId` and
 * `audioNote` in `src/data/adhkar.ts`), so nothing here invents a reciter and
 * nothing plays a file that is not this dhikr.
 *
 * No TTS lives here or anywhere in the playback path: the only voices are the
 * real recordings. A card with no verified recording is simply not playable.
 */

/** The published base for the per-dhikr Arabic recordings. */
export const HISN_AUDIO_BASE = "https://www.hisnmuslim.com/audio/ar/";

/**
 * A second per-dhikr set of the same book: the audio published with the
 * "Dua & Zikr (Hisnul Muslim)" Android app and mirrored on the Internet
 * Archive. One file per dhikr, numbered by the same book ids (`sound{id}.mp3`),
 * 64 kbps. Its files carry no ID3 credit, so nothing here names its reciter:
 * the app says "a Hisn al-Muslim recording" for these cards instead of putting
 * a sheikh's name on a voice we cannot attribute.
 *
 * Every id listed below was checked by transcribing the file and matching the
 * words to the card. Ids whose recording read more than the card (61, 69, 265)
 * or whose file was broken (178) stay on the credited hisnmuslim.com file.
 */
export const HISN_ARCHIVE_BASE =
  "https://archive.org/download/hisnulmuslim_202010/";

export const HISN_ARCHIVE_IDS: readonly number[] = [
  1, 3, 16, 18, 20, 21, 66, 77, 78, 79, 80, 81, 82, 84, 85, 86, 87, 88, 90, 91,
  93, 94, 95, 96, 97, 98, 105, 111, 179, 180, 207, 217,
];

/** True when this dhikr plays from the uncredited archive set. */
export function usesArchiveVoice(id: number): boolean {
  return HISN_ARCHIVE_IDS.includes(id);
}

/**
 * Build the recording URL from the dhikr's book id. Pure, so the tests can pin
 * the exact file a card will request without touching the network.
 */
export function hisnAudioUrl(id: number): string {
  return usesArchiveVoice(id)
    ? `${HISN_ARCHIVE_BASE}sound${id}.mp3`
    : `${HISN_AUDIO_BASE}${id}.mp3`;
}
