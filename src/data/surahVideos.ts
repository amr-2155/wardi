/**
 * Per-surah explanation videos (شرح السورة), opened on YouTube.
 *
 * Rules this list is built on, because it is religious content a user will
 * trust:
 *  - the app never hosts or re-publishes anything: the button opens the video
 *    on YouTube itself, in the phone's own browser/app;
 *  - one channel only for now: the official channel of Dr. Othman Alkamees
 *    (يوتيوب @othmanalkamees), whose "مفاتح الطلب" series explains one surah in
 *    two to three minutes with a clear structure. A single, known scholar is
 *    easier to vet than a mix of channels, and easy to replace wholesale if
 *    the user prefers someone else;
 *  - every entry was checked on the date in `checkedOn`: the URL resolves, and
 *    the video's own title names the same surah. A dead or mismatched link must
 *    be removed, never guessed at;
 *  - view counts are the numbers YouTube showed on that date. They are a
 *    tie-breaker for which video to pick, not a claim about quality.
 *
 * Coverage is deliberately small (the last ten surahs). Adding a surah means
 * verifying its link the same way; there is no fallback that invents one, and
 * a surah with no entry simply shows no button.
 */

export type SurahVideo = {
  /** Surah number, 1..114. */
  surah: number;
  /** YouTube video id — the part after watch?v=. */
  videoId: string;
  /** The video's own title, as YouTube shows it. */
  title: string;
  /** Channel that published it. */
  channel: string;
  /** Views as shown when this entry was checked. */
  views: string;
  /** Day this entry was verified live (YYYY-MM-DD). */
  checkedOn: string;
};

const ALKAMEES = "د. عثمان الخميس — القناة الرسمية";

export const SURAH_VIDEOS: readonly SurahVideo[] = [
  {
    surah: 114,
    videoId: "P0YrBsvSw5E",
    title: "38 - تفسير سورة الناس - مفاتح الطلب - عثمان الخميس",
    channel: ALKAMEES,
    views: "325K",
    checkedOn: "2026-12-01",
  },
  {
    surah: 113,
    videoId: "2VuOKgRYQIE",
    title: "37 - تفسير سورة الفلق - مفاتح الطلب - عثمان الخميس",
    channel: ALKAMEES,
    views: "427K",
    checkedOn: "2026-12-01",
  },
  {
    surah: 112,
    videoId: "22t7msP0akk",
    title: "36 - تفسير سورة الإخلاص - مفاتح الطلب - عثمان الخميس",
    channel: ALKAMEES,
    views: "395K",
    checkedOn: "2026-12-01",
  },
  {
    surah: 111,
    videoId: "LGiFOm-xgY0",
    title: "35 - سورة المسد - عثمان الخميس",
    channel: ALKAMEES,
    views: "8.4K",
    checkedOn: "2026-12-01",
  },
  {
    surah: 110,
    videoId: "QX8KAissmTk",
    title: "34 - تفسير سورة النصر - مفاتح الطلب - عثمان الخميس",
    channel: ALKAMEES,
    views: "90K",
    checkedOn: "2026-12-01",
  },
  {
    surah: 109,
    videoId: "3JQaKr0fxqc",
    title: "33 - تفسير سورة الكافرون - مفاتح الطلب - عثمان الخميس",
    channel: ALKAMEES,
    views: "91K",
    checkedOn: "2026-12-01",
  },
  {
    surah: 108,
    videoId: "DBvF1otBSuo",
    title: "32 - تفسير سورة الكوثر - مفاتح الطلب - عثمان الخميس",
    channel: ALKAMEES,
    views: "287K",
    checkedOn: "2026-12-01",
  },
  {
    surah: 107,
    videoId: "ILAKIn-AhYA",
    title: "31 - تفسير سورة الماعون - مفاتح الطلب - عثمان الخميس",
    channel: ALKAMEES,
    views: "206K",
    checkedOn: "2026-12-01",
  },
  {
    surah: 106,
    videoId: "mKAazHaGn6g",
    title: "30 - تفسير سورة قريش - مفاتح الطلب - عثمان الخميس",
    channel: ALKAMEES,
    views: "200K",
    checkedOn: "2026-12-01",
  },
  {
    surah: 105,
    videoId: "kpNy22lQebU",
    title: "29 - تفسير سورة الفيل - مفاتح الطلب - عثمان الخميس",
    channel: ALKAMEES,
    views: "184K",
    checkedOn: "2026-12-01",
  },
] as const;

/** The verified video for a surah, or null when there is none (never a guess). */
export function videoForSurah(surah: number): SurahVideo | null {
  return SURAH_VIDEOS.find((v) => v.surah === surah) ?? null;
}

/** The public watch URL. Built from the id, never stored as a second string. */
export function watchUrl(video: SurahVideo): string {
  return `https://www.youtube.com/watch?v=${video.videoId}`;
}
