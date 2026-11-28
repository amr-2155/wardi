"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { AudioReciter, AudioSurah, AudioTrack, AudioTrackQueue } from "@/lib/audio";
import { audioProvider } from "@/lib/audio";
import { resolveAudioSrc } from "@/lib/audio/cache";
import { useAudio, type UseAudioResult } from "@/hooks/useAudio";
import {
  loadAudioSettings,
  saveAudioSettings,
  loadAudioResume,
  saveAudioResume,
  clearAudioResume,
  type AudioSettings,
  type AudioResumePosition,
} from "@/lib/audio/storage";
import { isOnline } from "@/lib/net/connectivity";
import {
  nextVerseIndex,
  resolveVerseFailureOutcome,
} from "@/lib/audio/playback";

export interface AudioPlayerState {
  /** Currently selected reciter (null if none selected) */
  currentReciter: AudioReciter | null;
  /** Currently loaded surah (null if none loaded) */
  currentSurah: AudioSurah | null;
  /** Whether the reciter list is loading */
  recitersLoading: boolean;
  /** Error from fetching reciters or audio */
  error: string | null;
  /** Saved position for manual resume after a fail-stop (null if none) */
  resumePosition: AudioResumePosition | null;
  /** The AudioTrack currently loaded (if any) */
  currentTrack: AudioTrack | null;
  /** All available reciters (populated after loadReciters) */
  reciters: AudioReciter[];
  /** All 114 surahs */
  surahs: AudioSurah[];
  /** Current playback speed multiplier (persisted in audio settings). */
  playbackRate: number;
  /** Whether each ayah replays instead of advancing (persisted). */
  repeatAyah: boolean;
  /** Whether a finished surah rolls into the next one (persisted). */
  autoNextSurah: boolean;
  /** Sleep timer: epoch ms when playback should pause (null = off, session-only). */
  sleepTimerEndsAt: number | null;
  /** True while the full AudioPlayer is on screen; the MiniPlayer hides then
     so the two never stack. Session-only, set by AudioPlayer mount/unmount. */
  fullPlayerVisible: boolean;
  /** Sleep option: pause when the current surah finishes (session-only). */
  sleepAtSurahEnd: boolean;
}

export interface AudioPlayerActions {
  /** Fetch and load the reciter list. */
  loadReciters: () => Promise<void>;
  /** Select a reciter by ID. */
  selectReciter: (reciterId: string) => Promise<void>;
  /** Load and prepare a surah for playback. Pass autoplay to start playing
      as soon as the first verse's source lands on the element. */
  loadSurah: (surah: number, startAyah?: number, autoplay?: boolean) => Promise<void>;
  /** Play the loaded track. */
  play: () => void;
  /** Pause playback. */
  pause: () => void;
  /** Seek to a position in seconds. */
  seek: (seconds: number) => void;
  /** Previous track (previous surah). */
  previous: () => void;
  /** Next track (next surah). */
  next: () => void;
  /** Set volume (0–1). */
  setVolume: (volume: number) => void;
  /** Mute/unmute. */
  mute: () => void;
  /** Unmute. */
  unmute: () => void;
  /** Clear everything and stop playback. */
  reset: () => void;
  /** Stop playback and clear the queue/track (keeps reciter + surah). */
  stop: () => void;
  /** Resume from the saved fail-stop position (if any). */
  resume: () => void;
  /** Set playback speed (persisted, applied to the live element). */
  setPlaybackRate: (rate: number) => void;
  /** Toggle repeat-each-ayah mode (persisted). */
  toggleRepeatAyah: () => void;
  /** Toggle rolling into the next surah when one finishes. */
  toggleAutoNextSurah: () => void;
  /** Set a sleep timer in minutes (null cancels). Session-only. */
  setSleepTimer: (minutes: number | null) => void;
  /** Internal: AudioPlayer registers its visibility so the MiniPlayer hides
     itself while the full player is on screen. */
  setFullPlayerVisible: (visible: boolean) => void;
  /** Arm/disarm the end-of-surah sleep option. Arming clears the minute
     timer, and setting a minute timer disarms this: the two are mutually
     exclusive. Session-only. */
  setSleepAtSurahEnd: (on: boolean) => void;
}

export type AudioPlayerContextValue = AudioPlayerState & {
  player: UseAudioResult;
  actions: AudioPlayerActions;
};

const AudioPlayerContext = createContext<AudioPlayerContextValue | undefined>(
  undefined
);

export function useAudioPlayer(): AudioPlayerContextValue {
  const ctx = useContext(AudioPlayerContext);
  if (!ctx) {
    throw new Error(
      "useAudioPlayer must be used within an AudioPlayerProvider"
    );
  }
  return ctx;
}

const SURAH_COUNT = 114;

// Message shown when a verse fails while the browser reports offline.
// The saved position lets the user resume manually once reconnected.
const OFFLINE_VERSE_MSG =
  "يبدو أنك غير متصل بالإنترنت. تم حفظ موضعك — تحقق من الاتصال ثم استأنف يدويًا.";

export function AudioPlayerProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  // --- Reciter / surah data ---
  const [reciters, setReciters] = useState<AudioReciter[]>([]);
  const [surahs, setSurahs] = useState<AudioSurah[]>([]);
  const [recitersLoading, setRecitersLoading] = useState(false);
  const recitersLoadedRef = useRef(false);

  // --- Current playback state ---
  const [currentReciter, setCurrentReciter] = useState<AudioReciter | null>(
    null
  );
  const [currentSurah, setCurrentSurah] = useState<AudioSurah | null>(null);
  const [currentTrack, setCurrentTrack] = useState<AudioTrack | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Saved resume position for manual resume after a fail-stop (survives reload)
  const [resumePosition, setResumePosition] =
    useState<AudioResumePosition | null>(() => loadAudioResume());
  const [fullPlayerVisible, setFullPlayerVisible] = useState(false);

  // --- Settings persistence ---
  const [settings, setSettings] = useState<AudioSettings>(() =>
    loadAudioSettings()
  );

  // Persist settings whenever they change
  useEffect(() => {
    saveAudioSettings(settings);
  }, [settings]);

  // Repeat mode + saved speed, readable from the onEnded callback.
  const repeatAyahRef = useRef(settings.repeatAyah);
  useEffect(() => {
    repeatAyahRef.current = settings.repeatAyah;
  }, [settings.repeatAyah]);

  /* Auto-advance + the data it needs, readable from the onEnded callback. */
  const autoNextSurahRef = useRef(settings.autoNextSurah);
  useEffect(() => {
    autoNextSurahRef.current = settings.autoNextSurah;
  }, [settings.autoNextSurah]);
  const selectedReciterRef = useRef(settings.selectedReciter);
  useEffect(() => {
    selectedReciterRef.current = settings.selectedReciter;
  }, [settings.selectedReciter]);
  const surahsRef = useRef(surahs);
  useEffect(() => {
    surahsRef.current = surahs;
  }, [surahs]);

  // --- Sleep timer (session-only, never persisted) ---
  const [sleepTimerEndsAt, setSleepTimerEndsAt] = useState<number | null>(null);
  const [sleepAtSurahEnd, setSleepAtSurahEnd] = useState(false);
  const sleepAtSurahEndRef = useRef(sleepAtSurahEnd);
  useEffect(() => {
    sleepAtSurahEndRef.current = sleepAtSurahEnd;
  }, [sleepAtSurahEnd]);
  const setSleepAtSurahEndCb = useCallback((on: boolean) => {
    setSleepAtSurahEnd(on);
    if (on) setSleepTimerEndsAt(null);
  }, []);

  const setSleepTimerCb = useCallback((minutes: number | null) => {
    setSleepTimerEndsAt(
      minutes !== null && minutes > 0 ? Date.now() + minutes * 60_000 : null
    );
    if (minutes !== null && minutes > 0) setSleepAtSurahEnd(false);
  }, []);

  // --- Verse queue for sequential playback ---
  const [verseQueue, setVerseQueue] = useState<AudioTrackQueue | null>(null);
  const [currentVerseIndex, setCurrentVerseIndex] = useState(0);

  // Refs to access latest values in the onEnded callback without
  // re-creating the useAudio instance on every render.
  const verseQueueRef = useRef<AudioTrackQueue | null>(null);
  const currentVerseIndexRef = useRef(0);
  const playerRef = useRef<UseAudioResult | null>(null);
  /* play() is called right after loadSurah() resolves, before React has
     re-rendered with the new track. A ref keeps play() from seeing the old
     (null) state and silently doing nothing. */
  const currentTrackRef = useRef<AudioTrack | null>(null);
  /* Play intent recorded while the verse src is still resolving: play()
     before player.load() lands is a silent no-op, so the load path checks
     this ref and starts playback the moment the source is on the element. */
  const playWhenReadyRef = useRef(false);
  // Per-verse retry budget for fail-stop handling (reset on every new track)
  const verseRetryRef = useRef<{ url: string; retried: boolean }>({
    url: "",
    retried: false,
  });

  // Persist a resume position (saved verse) for manual resume.
  // Called on every verse advance and on every verse failure; cleared
  // ONLY when a surah genuinely completes.
  const persistResume = useCallback(
    (surah: number, ayah: number) => {
      const reciterId = settings.selectedReciter;
      if (!reciterId) return;
      const pos: AudioResumePosition = { surah, ayah, reciterId };
      saveAudioResume(pos);
      setResumePosition(pos);
    },
    [settings.selectedReciter]
  );

  /* Every track assignment goes through this setter so the ref is updated
     synchronously, not only after the next render. */
  const setTrack = useCallback((track: AudioTrack | null) => {
    currentTrackRef.current = track;
    setCurrentTrack(track);
  }, []);

  // onEnded callback for verse-to-verse transition
  const handleVerseEnded = useCallback(() => {
    const queue = verseQueueRef.current;
    const player = playerRef.current;
    if (!queue || queue.tracks.length === 0 || !player) {
      setTrack(null);
      return;
    }

    /* Memorization mode: replay the SAME verse instead of advancing. */
    if (repeatAyahRef.current) {
      const same = queue.tracks[currentVerseIndexRef.current];
      if (same) {
        void resolveAudioSrc(same.url, selectedReciterRef.current).then((u) => {
          player.load(u);
          void player.play().catch(() => {
            setError("تعذر متابعة تشغيل السورة تلقائيًا. يرجى الضغط على زر التشغيل.");
          });
        });
        return;
      }
    }

    const nextIndex = nextVerseIndex(
      queue.tracks.length,
      currentVerseIndexRef.current
    );
    if (nextIndex !== null) {
      const nextTrack = queue.tracks[nextIndex];
      setTrack(nextTrack);
      setCurrentVerseIndex(nextIndex);
      persistResume(queue.surah, nextTrack.ayah ?? nextIndex + 1);
      // Through the bounded verse cache: a cached verse replays offline.
      void resolveAudioSrc(nextTrack.url, selectedReciterRef.current).then((u) => {
        player.load(u);
        // Auto-resume playback for continuous surah playback
        void player.play().catch(() => {
          setError("تعذر متابعة تشغيل السورة تلقائيًا. يرجى الضغط على زر التشغيل.");
        });
      });
    } else {
      // Final verse ended — surah genuinely complete: clear saved position
      clearAudioResume();
      setResumePosition(null);
      /* Sleep at end of surah: stop here instead of rolling into the next
         surah, even when auto-next is on. One-shot: disarm after firing. */
      if (sleepAtSurahEndRef.current) {
        setSleepAtSurahEnd(false);
        playWhenReadyRef.current = false;
        setTrack(null);
        return;
      }
      /* Optional continuous listening: roll straight into the next surah.
         Repeat-ayah is intentionally not carried over; the new surah starts
         at verse 1 like any manual selection. */
      const finishedSurah = queue.surah;
      const reciterId = selectedReciterRef.current;
      const nextSurahData = surahsRef.current.find(
        (s) => s.number === finishedSurah + 1
      );
      if (
        autoNextSurahRef.current &&
        finishedSurah < SURAH_COUNT &&
        reciterId &&
        nextSurahData
      ) {
        void (async () => {
          try {
            const nextQueue = await audioProvider.getSurahAudioQueue(
              reciterId,
              finishedSurah + 1
            );
            if (!nextQueue || nextQueue.tracks.length === 0) {
              setTrack(null);
              return;
            }
            const first = nextQueue.tracks[0]!;
            setCurrentSurah(nextSurahData);
            setVerseQueue(nextQueue);
            setCurrentVerseIndex(0);
            setTrack(first);
            persistResume(finishedSurah + 1, first.ayah ?? 1);
            const u = await resolveAudioSrc(first.url, selectedReciterRef.current);
            player.load(u);
            void player.play().catch(() => {
              setError("تعذر متابعة تشغيل السورة تلقائيًا. يرجى الضغط على زر التشغيل.");
            });
          } catch {
            setTrack(null);
          }
        })();
        return;
      }
      setTrack(null);
    }
  }, [persistResume, setTrack]);

  // --- Core audio hook (HTML5 Audio) ---
  // The onEnded callback handles verse-to-verse sequential playback.
  const player = useAudio({
    onEnded: handleVerseEnded,
  });

  // Keep refs in sync (via effect to satisfy React refs rules)
  useEffect(() => {
    playerRef.current = player;
  }, [player]);

  useEffect(() => {
    verseQueueRef.current = verseQueue;
  }, [verseQueue]);

  useEffect(() => {
    currentVerseIndexRef.current = currentVerseIndex;
  }, [currentVerseIndex]);

  useEffect(() => {
    currentTrackRef.current = currentTrack;
  }, [currentTrack]);

  // Apply the saved speed whenever it changes (imperative; never recreates
  // the audio element). Placed after the ref-sync effects: playerRef is
  // written above, and reading it earlier trips the immutability rule.
  useEffect(() => {
    playerRef.current?.setPlaybackRate(settings.playbackRate);
  }, [settings.playbackRate]);

  // Sleep timer countdown: pause when it fires (cleanup cancels on change).
    useEffect(() => {
    if (sleepTimerEndsAt === null) return;
    const id = setTimeout(() => {
      setSleepTimerEndsAt(null);
      playWhenReadyRef.current = false;
      playerRef.current?.pause();
    }, Math.max(0, sleepTimerEndsAt - Date.now()));
    return () => clearTimeout(id);
  }, [sleepTimerEndsAt]);

  // --- Load reciters + surahs on mount ---
  const loadReciters = useCallback(async () => {
    setRecitersLoading(true);
    try {
      const [recitersData, surahsData] = await Promise.all([
        audioProvider.getReciters(),
        audioProvider.getSurahs(),
      ]);
      setReciters(recitersData);
      setSurahs(surahsData);

      // Auto-select saved reciter if available
      if (settings.selectedReciter) {
        const savedReciter = recitersData.find(
          (r) => r.id === settings.selectedReciter
        );
        if (savedReciter) {
          setCurrentReciter(savedReciter);
        }
      }

      setError(null);
    } catch {
      setError(
        isOnline()
          ? "تعذر تحميل قائمة القراء. يرجى المحاولة لاحقًا."
          : "يبدو أنك غير متصل بالإنترنت. تحقق من الاتصال ثم أعد المحاولة."
      );
      // Fall back to static surah data so UI still works
      const fallbackSurahs = await audioProvider.getSurahs();
      setSurahs(fallbackSurahs);
    } finally {
      setRecitersLoading(false);
    }
    recitersLoadedRef.current = true;
  }, [settings.selectedReciter]);

  useEffect(() => {
    if (!recitersLoadedRef.current) {
      void loadReciters();
    }
  }, [loadReciters]);

  // --- Audio event sync: verse failure → retry once, then fail-stop ---
  // Fail-stop means: NEVER advance to the next verse on error (skipping a
  // failed verse would silently alter the recitation). Instead the position
  // is saved for manual resume. The retry budget resets on every new track.
  useEffect(() => {
    verseRetryRef.current = { url: "", retried: false };
  }, [currentTrack?.url]);

  useEffect(() => {
    if (!player.error || !currentTrack || !currentSurah) return;
    const reciterId = settings.selectedReciter;
    if (!reciterId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setError(player.error);
      return;
    }
    const trackUrl = currentTrack.url;
    const ayah = currentTrack.ayah ?? currentVerseIndex + 1;
    if (verseRetryRef.current.url !== trackUrl) {
      verseRetryRef.current = { url: trackUrl, retried: false };
    }
    if (
      resolveVerseFailureOutcome(verseRetryRef.current.retried) ===
      "retry-same"
    ) {
      // Single retry of the SAME verse — position is saved first so a
      // second identical failure still leaves a valid resume point.
      verseRetryRef.current.retried = true;
      persistResume(currentSurah.number, ayah);
      void resolveAudioSrc(trackUrl, selectedReciterRef.current).then((u) => {
        player.load(u);
        void player.play().catch(() => {
          // A play rejection surfaces again via player.error → fail-stop below.
        });
      });
      return;
    }
    // Fail-stop: save position for manual resume, do not advance.
    persistResume(currentSurah.number, ayah);
    setError(isOnline() ? player.error : OFFLINE_VERSE_MSG);
  }, [
    player.error,
    currentTrack,
    currentSurah,
    currentVerseIndex,
    player,
    settings.selectedReciter,
    persistResume,
  ]);

  // --- Actions ---

  // Internal: load a surah for a specific reciter.
  // Loads the verse-level audio queue for sequential playback.
  // startAyah (default 1) supports manual resume from a saved position.
  const loadSurahInternal = useCallback(
    async (
      surahNum: number,
      reciterId?: string,
      startAyah = 1,
      autoplay = false
    ) => {
      const reciterIdResolved = reciterId ?? settings.selectedReciter;
      if (!reciterIdResolved) {
        setError("اختر قارئًا أولًا.");
        return;
      }

      // Validate surah number
      if (surahNum < 1 || surahNum > SURAH_COUNT) {
        setError("رقم السورة غير صالح.");
        return;
      }

      const surahData = surahs.find((s) => s.number === surahNum);
      if (!surahData) {
        setError("لم يتم العثر على السورة.");
        return;
      }

      setError(null);
      setCurrentSurah(surahData);

      // Clamp the resume verse into the surah range (default: verse 1)
      const startAyahSafe =
        Number.isInteger(startAyah) &&
        startAyah >= 1 &&
        startAyah <= surahData.ayahCount
          ? startAyah
          : 1;
      const startIndex = startAyahSafe - 1;

      // Clear previous queue
      setVerseQueue(null);
      setCurrentVerseIndex(startIndex);
      setTrack(null);

      try {
        const queue = await audioProvider.getSurahAudioQueue(
          reciterIdResolved,
          surahNum
        );
        if (!queue || queue.tracks.length === 0) {
          setError(
            isOnline()
              ? "تعذر العثور على ملف الصوت للسورة."
              : "يبدو أنك غير متصل بالإنترنت. تحقق من الاتصال ثم أعد المحاولة."
          );
          setTrack(null);
          return;
        }

        setVerseQueue(queue);
        const firstTrack = queue.tracks[startIndex] ?? queue.tracks[0];
        setTrack(firstTrack);
        setCurrentVerseIndex(startIndex);

        // Load the first verse into the player (through the verse cache).
        void resolveAudioSrc(firstTrack.url, selectedReciterRef.current).then((u) => {
          player.load(u);
          const want = autoplay || playWhenReadyRef.current;
          playWhenReadyRef.current = false;
          if (want) void player.play().catch(() => {});
        });
      } catch {
        setError(
          isOnline()
            ? "حدث خطأ أثناء تحميل الصوت."
            : "يبدو أنك غير متصل بالإنترنت. تحقق من الاتصال ثم أعد المحاولة."
        );
        setTrack(null);
      }
    },
    [settings.selectedReciter, surahs, player, setTrack]
  );

  const selectReciter = useCallback(
    async (reciterId: string) => {
      /* "" is the list view's "back to reciters": clear the selection so the
         reciter list shows. It used to fall into the not-found branch and
         the back button did nothing. */
      if (reciterId === "") {
        setCurrentReciter(null);
        setSettings((prev) => ({ ...prev, selectedReciter: "" }));
        setError(null);
        return;
      }
      const reciter = reciters.find((r) => r.id === reciterId);
      if (!reciter) {
        setError("لم يتم العثر على القارئ المطلوب.");
        return;
      }

      setCurrentReciter(reciter);
      setSettings((prev) => ({ ...prev, selectedReciter: reciterId }));

      // If we had a track loaded, reload it with the new reciter; keep
      // playing when the user was listening (it used to just stop), and
      // keep the verse position instead of restarting from ayah 1.
      if (currentSurah) {
        const keepPlaying = playerRef.current?.isPlaying ?? false;
        const keepAyah = currentTrackRef.current?.ayah ?? 1;
        await loadSurahInternal(currentSurah.number, reciterId, keepAyah, keepPlaying);
      }

      setError(null);
    },
    [reciters, currentSurah, loadSurahInternal]
  );

  const loadSurah = useCallback(
    (surahNum: number, startAyah?: number, autoplay = false) =>
      loadSurahInternal(surahNum, undefined, startAyah, autoplay),
    [loadSurahInternal]
  );

  const selectReciterCb = useCallback(
    (reciterId: string) => selectReciter(reciterId),
    [selectReciter]
  );

  // Resume from a saved fail-stop position. Never fires automatically on app
  // start; the banner tap is what triggers it, and that tap starts playing.
  const resumeCb = useCallback(async () => {
    const pos = loadAudioResume();
    if (!pos) return;
    const reciter = reciters.find((r) => r.id === pos.reciterId);
    if (reciter) {
      setCurrentReciter(reciter);
      setSettings((prev) => ({ ...prev, selectedReciter: pos.reciterId }));
    }
    await loadSurahInternal(pos.surah, pos.reciterId, pos.ayah, true);
  }, [reciters, loadSurahInternal]);

  const playCb = useCallback(() => {
    /* Never bail on a stale render-time `currentTrack`: loadSurah() sets the
       track and resolves in the same async action that then calls play(). */
    if (!currentTrackRef.current) return;
    playWhenReadyRef.current = true;
    void player.play();
  }, [player]);

  const pauseCb = useCallback(() => {
    playWhenReadyRef.current = false;
    player.pause();
  }, [player]);

  const seekCb = useCallback(
    (seconds: number) => {
      player.seek(seconds);
    },
    [player]
  );

  const previousCb = useCallback(() => {
    // Previous → previous surah; keep playing if the user was listening.
    if (!currentSurah || currentSurah.number <= 1) return;
    const keepPlaying =
      (playerRef.current?.isPlaying ?? false) || playWhenReadyRef.current;
    void loadSurahInternal(currentSurah.number - 1, undefined, 1, keepPlaying);
  }, [currentSurah, loadSurahInternal]);

  const nextCb = useCallback(() => {
    // Next → next surah; keep playing if the user was listening.
    if (!currentSurah || currentSurah.number >= SURAH_COUNT) return;
    const keepPlaying =
      (playerRef.current?.isPlaying ?? false) || playWhenReadyRef.current;
    void loadSurahInternal(currentSurah.number + 1, undefined, 1, keepPlaying);
  }, [currentSurah, loadSurahInternal]);

  // --- Lock screen / media keys (Media Session API) ---
  // Shows the recited surah + reciter on the lock screen and notification
  // shade, and wires headset / lock-screen buttons to the player.
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) {
      return;
    }
    const ms = navigator.mediaSession;
    ms.setActionHandler("play", () => playCb());
    ms.setActionHandler("pause", () => pauseCb());
    ms.setActionHandler("previoustrack", () => previousCb());
    ms.setActionHandler("nexttrack", () => nextCb());
    ms.setActionHandler("seekto", (details) => {
      if (details.seekTime !== undefined) seekCb(details.seekTime);
    });
    ms.setActionHandler("seekbackward", () => {
      const p = playerRef.current;
      if (p) seekCb(Math.max(0, p.currentTime - 10));
    });
    ms.setActionHandler("seekforward", () => {
      const p = playerRef.current;
      if (p) seekCb(Math.min(p.duration || p.currentTime + 10, p.currentTime + 10));
    });
    return () => {
      ms.setActionHandler("play", null);
      ms.setActionHandler("pause", null);
      ms.setActionHandler("previoustrack", null);
      ms.setActionHandler("nexttrack", null);
      ms.setActionHandler("seekto", null);
      ms.setActionHandler("seekbackward", null);
      ms.setActionHandler("seekforward", null);
    };
  }, [playCb, pauseCb, previousCb, nextCb, seekCb]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) {
      return;
    }
    if (!currentSurah || !currentTrack) return;
    navigator.mediaSession.metadata = new window.MediaMetadata({
      title:
        currentTrack.ayah !== undefined
          ? `${currentSurah.name} · ${currentTrack.ayah}`
          : currentSurah.name,
      artist: currentReciter?.name ?? "",
      album: "Wardi",
      artwork: [{ src: "/icon.png", sizes: "512x512", type: "image/png" }],
    });
  }, [currentSurah, currentReciter, currentTrack]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) {
      return;
    }
    navigator.mediaSession.playbackState = player.isPlaying
      ? "playing"
      : currentTrack
        ? "paused"
        : "none";
  }, [player.isPlaying, currentTrack]);

  /* Lock-screen progress bar + seek position. Unsupported or not-yet-loaded
     durations are skipped; bad input on older engines is swallowed. */
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) {
      return;
    }
    const ms = navigator.mediaSession;
    if (!("setPositionState" in ms)) return;
    const d = player.duration;
    if (!Number.isFinite(d) || d <= 0) return;
    try {
      ms.setPositionState({
        duration: d,
        position: Math.min(player.currentTime, d),
        playbackRate: settings.playbackRate,
      });
    } catch {
      // older engines reject positions outside [0, duration]
    }
  }, [player.currentTime, player.duration, settings.playbackRate]);

  const setVolumeCb = useCallback(
    (volume: number) => {
      player.setVolume(volume);
      setSettings((prev) => ({ ...prev, volume }));
    },
    [player]
  );

  const muteCb = useCallback(() => {
    player.mute();
  }, [player]);

  const unmuteCb = useCallback(() => {
    player.unmute();
  }, [player]);

  const resetCb = useCallback(() => {
    player.stop();
    setCurrentReciter(null);
    setCurrentSurah(null);
    setTrack(null);
    setVerseQueue(null);
    setCurrentVerseIndex(0);
    setError(null);
  }, [player, setTrack]);

  const stopCb = useCallback(() => {
    player.stop();
    setTrack(null);
    setVerseQueue(null);
    setCurrentVerseIndex(0);
    setError(null);
  }, [player, setTrack]);

  // Restore playback position when a surah is reloaded
  useEffect(() => {
    if (currentTrack && currentSurah && settings.lastPlayedSurah === currentSurah.number) {
      // Seek to saved position if within the track
      const pos = settings.lastPosition;
      if (pos > 0) {
        // Use a setTimeout to ensure the audio metadata is loaded
        const id = setTimeout(() => {
          player.seek(pos);
        }, 500);
        return () => clearTimeout(id);
      }
    }
  }, [currentTrack, currentSurah, player, settings.lastPlayedSurah, settings.lastPosition]);

  // Persist last played surah when it changes
  useEffect(() => {
    if (currentSurah) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSettings((prev) => ({ ...prev, lastPlayedSurah: currentSurah.number }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSurah?.number]);

  const setPlaybackRateCb = useCallback((rate: number) => {
    setSettings((prev) => ({ ...prev, playbackRate: rate }));
  }, []);

  const toggleRepeatAyahCb = useCallback(() => {
    setSettings((prev) => ({ ...prev, repeatAyah: !prev.repeatAyah }));
  }, []);

  const toggleAutoNextSurahCb = useCallback(() => {
    setSettings((prev) => ({ ...prev, autoNextSurah: !prev.autoNextSurah }));
  }, []);

  const contextValue: AudioPlayerContextValue = {
    // State
    currentReciter,
    currentSurah,
    recitersLoading,
    error,
    resumePosition,
    currentTrack,
    // Data
    reciters,
    surahs,
    playbackRate: settings.playbackRate,
    repeatAyah: settings.repeatAyah,
    autoNextSurah: settings.autoNextSurah,
    sleepTimerEndsAt,
    fullPlayerVisible,
    sleepAtSurahEnd,
    // Player
    player,
    // Actions
    actions: {
      loadReciters,
      selectReciter: selectReciterCb,
      loadSurah,
      play: playCb,
      pause: pauseCb,
      seek: seekCb,
      previous: previousCb,
      next: nextCb,
      setVolume: setVolumeCb,
      mute: muteCb,
      unmute: unmuteCb,
      reset: resetCb,
      stop: stopCb,
      resume: resumeCb,
      setPlaybackRate: setPlaybackRateCb,
      toggleRepeatAyah: toggleRepeatAyahCb,
      toggleAutoNextSurah: toggleAutoNextSurahCb,
      setSleepTimer: setSleepTimerCb,
      setFullPlayerVisible,
      setSleepAtSurahEnd: setSleepAtSurahEndCb,
    },
  };

  return (
    <AudioPlayerContext.Provider value={contextValue}>
      {children}
    </AudioPlayerContext.Provider>
  );
}
