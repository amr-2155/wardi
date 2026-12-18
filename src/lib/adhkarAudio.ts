/**
 * Listening to the adhkar.
 *
 * Two honest kinds of audio, both real recordings by a named reciter — never a
 * synthesized voice:
 *
 * - Quran cards carry `audio` verse references. Their words are played from the
 *   real per-ayah recordings of the Quran.com CDN, recited by the reciter the
 *   reader picked. Because the reference is the verse the card was written
 *   from, the recording matches the text word for word — it is not a generic
 *   file and it is never another sheikh's voice.
 * - Hadith cards carry `hisnId`, the dhikr's id in Hisn al-Muslim, whose
 *   per-dhikr recording is read by the reciter credited inside the file's own
 *   tags (see `@/lib/audio/hisnmuslim`). The id was attached only after the
 *   recording's words were matched to the card's; where the recording says
 *   more or follows the book's wording, the card says so through `audioNote`.
 *
 * A card with neither reference has no verified recording. It is not playable:
 * the UI hides the control, and nothing here falls back to a machine voice.
 *
 * One module-level <audio> element plays everything, so two recitations can
 * never overlap, and the screen subscribes through `useSyncExternalStore` so
 * the list and the recite page always show the same player state.
 */

import { Capacitor, registerPlugin } from "@capacitor/core";
import { useSyncExternalStore } from "react";
import type { DhikrAyahRef, DhikrItem } from "@/data/adhkar";
import { hisnAudioUrl } from "@/lib/audio/hisnmuslim";
import { adhkarClip } from "@/lib/audio/adhkarClips";
import { getReciterInfo, quranComProvider } from "@/lib/audio/quran-com";
import type { AudioTrackQueue } from "@/lib/audio/types";
import { getLocaleFromStorage, t as translate, type Locale } from "@/lib/locale";
import { isOnline } from "@/lib/net/connectivity";

/* ------------------------------------------------------------------ */
/* Reciters                                                            */
/* ------------------------------------------------------------------ */

/**
 * The reciters offered here are exactly the Quran.com ids we have verified to
 * serve a per-ayah file for every verse the adhkar reference: all 21 verses
 * were downloaded from each one before it was listed. The list grew to nine in
 * 1.5.6 so the reader can pick the calm one by ear — measured from slowest to
 * fastest they are Al-Husary (12), AbdulBaset (2), Minshawi (9), Alafasy (7),
 * Shatri (4), Rifai (5), Sudais (3), Shuraym (10). They apply to the Quran
 * cards only: the hadith recordings come from Hisn al-Muslim, whose reciter
 * is fixed.
 */
export const ADHKAR_RECITER_IDS = [
  "7",
  "3",
  "4",
  "9",
  "5",
  "2",
  "6",
  "10",
  "12",
] as const;

export type AdhkarReciterId = (typeof ADHKAR_RECITER_IDS)[number];

export const DEFAULT_ADHKAR_RECITER: AdhkarReciterId = "7";

const RECITER_KEY = "ward:v2:adhkar-reciter:v1";

export type AdhkarReciterOption = { id: AdhkarReciterId; name: string };

/** The stored choice, falling back to a reciter we know exists. */
export function loadAdhkarReciter(): AdhkarReciterId {
  try {
    const raw = localStorage.getItem(RECITER_KEY);
    if (raw && (ADHKAR_RECITER_IDS as readonly string[]).includes(raw)) {
      return raw as AdhkarReciterId;
    }
  } catch {
    /* Private mode: keep the default for this session. */
  }
  return DEFAULT_ADHKAR_RECITER;
}

export function saveAdhkarReciter(id: string): void {
  if (!(ADHKAR_RECITER_IDS as readonly string[]).includes(id)) return;
  try {
    localStorage.setItem(RECITER_KEY, id);
  } catch {
    /* The choice simply will not survive a restart. */
  }
}

/** Display names in the reader's language, from the one reciter table. */
export function adhkarReciters(locale: Locale): AdhkarReciterOption[] {
  return ADHKAR_RECITER_IDS.map((id) => {
    const info = getReciterInfo(id);
    return {
      id,
      name: info ? (locale === "ar" ? info.name : info.englishName) : id,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Player state                                                        */
/* ------------------------------------------------------------------ */

export type AdhkarAudioStatus = "idle" | "loading" | "playing" | "paused" | "error";

export type AdhkarAudioError = "offline" | "failed" | null;

/** Which of the two real sources a card plays from. */
export type AdhkarAudioSource = "quran" | "hisn" | "alafasy" | "shuwayir";

export type AdhkarAudioState = {
  /** Which dhikr the player belongs to, so another card cannot steal the UI. */
  dhikrId: string | null;
  status: AdhkarAudioStatus;
  error: AdhkarAudioError;
  /** Where the current playback comes from, so the UI can label it correctly. */
  source: AdhkarAudioSource | null;
  /** The Quran reciter loaded for the current playback (null for a Hisn card). */
  reciterId: AdhkarReciterId | null;
  /** Repeat the recording until the caller stops it (adhkar counting). */
  repeat: boolean;
  /** How many full recitations have finished since playback started. The
   *  recite screen watches this to move the counter one step per recitation,
   *  so the count follows the voice instead of a timer. */
  repetitions: number;
  /** Seconds played of the current track and its length, for the progress bar. */
  position: number;
  duration: number;
  /** While the whole adhkar ward is being read through: 1-based position and
   *  the number of cards in the run. Null when no ward run is active. */
  wardIndex: number | null;
  wardTotal: number | null;
  /** True once a ward run reached its last card, so the screen can say it
   *  finished instead of silently going quiet. */
  wardFinished: boolean;
};

const IDLE: AdhkarAudioState = {
  dhikrId: null,
  status: "idle",
  error: null,
  source: null,
  reciterId: null,
  repeat: false,
  repetitions: 0,
  position: 0,
  duration: 0,
  wardIndex: null,
  wardTotal: null,
  wardFinished: false,
};

let state: AdhkarAudioState = IDLE;
const listeners = new Set<() => void>();

function publish(patch: Partial<AdhkarAudioState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAdhkarAudio(): AdhkarAudioState {
  return useSyncExternalStore(subscribe, () => state, () => IDLE);
}

/* ------------------------------------------------------------------ */
/* Background playback (Android)                                       */
/* ------------------------------------------------------------------ */

/**
 * A page's <audio> element stops the moment Android suspends the WebView, so
 * the morning/evening adhkar went quiet as soon as the screen locked. Inside
 * the app the same recordings are handed to the native media service the
 * tafsir player already uses: a foreground service with a MediaSession, which
 * keeps playing through a locked screen and offers lock-screen controls.
 *
 * The service reports its own state back, and `sura: 0` marks an adhkar
 * session, so a tafsir surah playing at the same time is never mistaken for
 * this one. On the web the bridge is absent and the element path below runs
 * exactly as before.
 */
type NativePlaybackEvent = {
  sura: number;
  index: number;
  count: number;
  state: string;
  message: string;
};
type NativePositionEvent = { sura: number; position: number; duration: number };

type AdhkarNativeBridge = {
  playUrls: (o: {
    urls: string[];
    title: string;
    source: string;
    loop: boolean;
    index: number;
  }) => Promise<void>;
  control: (o: { action: "pause" | "resume" | "stop" }) => Promise<void>;
  playbackState: () => Promise<{
    sura: number;
    index: number;
    count: number;
    state: string;
  }>;
  addListener: (
    name: string,
    cb: (event: never) => void
  ) => Promise<{ remove: () => void | Promise<void> }>;
};

const nativePlugin = registerPlugin<AdhkarNativeBridge>("TafsirAudio");

function nativeBridge(): AdhkarNativeBridge | null {
  try {
    return Capacitor.isNativePlatform() ? nativePlugin : null;
  } catch {
    return null;
  }
}

let nativeWired = false;
/** Last progress percent published, so a clip costs ~100 renders. */
let nativePct = -1;

function wireNative(b: AdhkarNativeBridge): void {
  if (nativeWired) return;
  nativeWired = true;
  void b
    .addListener("tafsirPlayback", (raw) => {
      const e = raw as unknown as NativePlaybackEvent;
      if (e.sura !== 0) return;
      if (e.state === "playing") {
        if (e.message === "repeat") {
          publish({ repetitions: state.repetitions + 1 });
        }
        publish({ status: "playing", error: null });
      } else if (e.state === "paused") {
        publish({ status: "paused" });
      } else if (e.state === "error") {
        publish({ status: "error", error: "failed" });
      } else if (state.status !== "idle") {
        if (!advanceWard()) publish({ status: "idle" });
      }
    })
    .catch(() => {
      nativeWired = false;
    });
  void b
    .addListener("tafsirPosition", (raw) => {
      const e = raw as unknown as NativePositionEvent;
      if (e.sura !== 0 || e.duration <= 0) return;
      const pct = Math.round((e.position / e.duration) * 100);
      if (pct === nativePct) return;
      nativePct = pct;
      publish({ position: e.position / 1000, duration: e.duration / 1000 });
    })
    .catch(() => {});
  /* Coming back to the page: the service may have moved on while the WebView
     was suspended, so read the real state instead of trusting the last event. */
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible" || !nativeWired) return;
      void b
        .playbackState()
        .then((ps) => {
          if (ps.sura !== 0) return;
          if (ps.state === "playing" && state.status !== "playing") {
            publish({ status: "playing", error: null });
          } else if (ps.state === "paused" && state.status === "playing") {
            publish({ status: "paused" });
          } else if (
            (ps.state === "stopped" || ps.state === "ended" || ps.state === "error") &&
            state.status !== "idle"
          ) {
            publish({ status: ps.state === "error" ? "error" : "idle" });
          }
        })
        .catch(() => {});
    });
  }
}

/* ------------------------------------------------------------------ */
/* The single audio element                                            */
/* ------------------------------------------------------------------ */

let audio: HTMLAudioElement | null = null;
let queue: string[] = [];
let queueIndex = 0;
/** Bumped by every start/stop, so a late async result cannot hijack playback. */
let session = 0;

/** The ward run: the playable cards of one adhkar category, read in order. */
let wardItems: DhikrItem[] | null = null;
let wardAt = 0;

/** Move to the next card of a running ward, or end the run. */
function advanceWard(): boolean {
  if (!wardItems) return false;
  if (wardAt + 1 >= wardItems.length) {
    wardItems = null;
    publish({ wardIndex: null, wardTotal: null, wardFinished: true });
    return false;
  }
  wardAt += 1;
  publish({ wardIndex: wardAt + 1 });
  void start(wardItems[wardAt], false);
  return true;
}

const queueCache = new Map<string, AudioTrackQueue | null>();

function element(): HTMLAudioElement {
  if (!audio) {
    audio = new Audio();
    audio.preload = "auto";
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("playing", () => publish({ status: "playing", error: null }));
    audio.addEventListener("loadedmetadata", () =>
      publish({ duration: Number.isFinite(audio!.duration) ? audio!.duration : 0 })
    );
    /* Progress: republish only when the visible percent moves, so a clip costs
       about 100 renders instead of one per timeupdate tick. */
    let lastPct = -1;
    audio.addEventListener("timeupdate", () => {
      const d = Number.isFinite(audio!.duration) ? audio!.duration : 0;
      const t = audio!.currentTime || 0;
      const pct = d > 0 ? Math.round((t / d) * 100) : 0;
      if (pct === lastPct) return;
      lastPct = pct;
      publish({ position: t, duration: d });
    });
    audio.addEventListener("error", () => {
      /* Reset/teardown can surface an empty-source error; only a real
         playback failure (while something is loaded) is worth reporting. */
      if (state.status === "idle") return;
      publish({ status: "error", error: "failed" });
    });
  }
  return audio;
}

function onEnded(): void {
  if (queueIndex + 1 >= queue.length) {
    /* One full recitation is one repetition: report it, then loop the same
       recording so the counter and the voice stay in step. */
    if (state.repeat && state.status === "playing") {
      publish({ repetitions: state.repetitions + 1 });
      queueIndex = 0;
      void playTrack();
      return;
    }
    if (advanceWard()) return;
    publish({ status: "idle" });
    return;
  }
  queueIndex += 1;
  void playTrack();
}

async function playTrack(): Promise<void> {
  const el = element();
  const url = queue[queueIndex];
  if (!url) {
    publish({ status: "error", error: "failed" });
    return;
  }
  try {
    el.src = url;
    await el.play();
  } catch {
    publish({ status: "error", error: "failed" });
  }
}

/** Stop the element without touching the published state. */
function silenceElement(): void {
  if (!audio) return;
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
  queue = [];
  queueIndex = 0;
}

/* ------------------------------------------------------------------ */
/* Which cards are playable                                            */
/* ------------------------------------------------------------------ */

/**
 * A card is playable only when it has a verified real recording: a Quran verse
 * reference, or a Hisn al-Muslim dhikr id. Everything else has no voice.
 */
export function canPlayDhikr(item: DhikrItem): boolean {
  /* Quran cards play the chosen Quran.com reciter; a hadith card plays only a
     clip that was cut from the Al-Shuway'ir chapter recording and verified, so
     a card with neither stays silent rather than borrowing a wrong voice. */
  return (item.audio?.length ?? 0) > 0 || adhkarClip(item.id) !== null;
}

/* ------------------------------------------------------------------ */
/* Verse URLs                                                          */
/* ------------------------------------------------------------------ */

/**
 * Resolve the stored verse references to real recordings of the chosen
 * reciter, in reading order.
 *
 * `getSurahAudioQueue` derives the CDN directory from one API call per surah
 * (it does not download audio), so a card that spans four verses still needs a
 * single request. The derived queue is cached per reciter+surah: al-Baqarah
 * alone would otherwise be rebuilt for every card that opens it.
 */
async function resolveAyahUrls(
  refs: DhikrAyahRef[],
  reciterId: AdhkarReciterId
): Promise<string[]> {
  const bySurah = new Map<number, DhikrAyahRef[]>();
  for (const ref of refs) {
    const list = bySurah.get(ref.surah) ?? [];
    list.push(ref);
    bySurah.set(ref.surah, list);
  }

  const urls: string[] = [];
  for (const [surah, list] of bySurah) {
    const key = `${reciterId}:${surah}`;
    let tracks = queueCache.get(key);
    if (tracks === undefined) {
      tracks = await quranComProvider.getSurahAudioQueue(reciterId, surah);
      queueCache.set(key, tracks);
    }
    if (!tracks) throw new Error("no audio for this surah");
    for (const ref of list) {
      const track = tracks.tracks.find((candidate) => candidate.ayah === ref.ayah);
      if (!track) throw new Error(`no audio for ${surah}:${ref.ayah}`);
      urls.push(track.url);
    }
  }
  return urls;
}

/* ------------------------------------------------------------------ */
/* Public controls                                                     */
/* ------------------------------------------------------------------ */

/** Stop everything and go back to the resting state. */
export function stopAdhkarAudio(): void {
  session += 1;
  silenceElement();
  const b = nativeBridge();
  if (b) void b.control({ action: "stop" }).catch(() => {});
  state = IDLE;
  for (const listener of listeners) listener();
}

/**
 * Read the whole ward with one tap: every card that has a verified recording,
 * in the order they are shown, in one voice. The run advances by itself when a
 * card ends and reports its position so the screen can follow it.
 */
export function startWardAudio(items: DhikrItem[]): void {
  const playable = items.filter(canPlayDhikr);
  if (playable.length === 0) return;
  wardItems = playable;
  wardAt = 0;
  publish({ wardIndex: 1, wardTotal: playable.length, wardFinished: false });
  void start(playable[0], false);
}

export function stopWardAudio(): void {
  wardItems = null;
  publish({ wardIndex: null, wardTotal: null, wardFinished: false });
  stopAdhkarAudio();
}

/**
 * One button for play / pause / resume. Switching to another dhikr always stops
 * the previous recording first, so the two can never be heard together.
 */
export function toggleDhikrAudio(item: DhikrItem, repeat = false): void {
  if (!canPlayDhikr(item)) return;
  if (wardItems) {
    wardItems = null;
    publish({ wardIndex: null, wardTotal: null });
  }

  const sameDhikr = state.dhikrId === item.id;

  const b = nativeBridge();

  if (sameDhikr && state.status === "playing") {
    if (b) {
      void b.control({ action: "pause" }).catch(() => {});
    } else {
      audio?.pause();
    }
    publish({ status: "paused" });
    return;
  }

  if (sameDhikr && state.status === "paused" && state.error === null) {
    if (b) {
      publish({ status: "playing" });
      void b.control({ action: "resume" }).catch(() => publish({ status: "paused" }));
      return;
    }
    publish({ status: "playing" });
    void element()
      .play()
      .catch(() => publish({ status: "paused" }));
    return;
  }

  void start(item, repeat);
}

async function start(item: DhikrItem, repeat = false): Promise<void> {
  const token = ++session;
  silenceElement();

  const refs = item.audio ?? [];
  const clip = refs.length === 0 ? adhkarClip(item.id) : null;
  const fromHisn = refs.length === 0 && clip === null;

  if (fromHisn && typeof item.hisnId !== "number") {
    publish({ dhikrId: item.id, status: "error", error: "failed", source: null, reciterId: null });
    return;
  }

  const reciterId = fromHisn ? null : loadAdhkarReciter();
  publish({
    dhikrId: item.id,
    status: "loading",
    error: null,
    source: clip ? clip.reciter : fromHisn ? "hisn" : "quran",
    reciterId,
    repeat,
    repetitions: 0,
  });

  if (!isOnline()) {
    publish({ status: "error", error: "offline" });
    return;
  }

  let urls: string[];
  if (clip) {
    urls = [clip.url];
  } else if (fromHisn) {
    urls = [hisnAudioUrl(item.hisnId as number)];
  } else {
    try {
      urls = await resolveAyahUrls(refs, reciterId as AdhkarReciterId);
    } catch {
      if (token === session) publish({ status: "error", error: "failed" });
      return;
    }
  }

  /* The reader may have changed page, or pressed stop, while the URLs were
     being resolved: the late result must not start playing over that. */
  if (token !== session) return;
  if (urls.length === 0) {
    publish({ status: "error", error: "failed" });
    return;
  }

  const b = nativeBridge();
  if (b) {
    wireNative(b);
    nativePct = -1;
    queue = [];
    queueIndex = 0;
    try {
      await b.playUrls({
        urls,
        title: item.title || translate(getLocaleFromStorage(), "adhkar.title"),
        source:
          (reciterId !== null && getReciterInfo(reciterId)?.name) || "",
        loop: repeat,
        index: 0,
      });
    } catch {
      if (token === session) publish({ status: "error", error: "failed" });
    }
    return;
  }

  queue = urls;
  queueIndex = 0;
  await playTrack();
}
