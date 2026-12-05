/**
 * Bridge to the native tafsir audio plugin (download per surah, delete,
 * background playback). Only exists inside the Android app; on the web the
 * option is simply not offered.
 */
import { Capacitor, registerPlugin } from "@capacitor/core";
import { useCallback, useEffect, useState } from "react";
import {
  TAFSIR_AUDIO_BASE,
  TAFSIR_AUDIO_GAPS,
  tafsirFilesForSurah,
  tafsirTotalBytes,
} from "@/data/tafsirAudio";

type Listener = { remove: () => void | Promise<void> };
export type TafsirBridge = {
  status: (o: {
    sura: number;
    files: { name: string; size: number }[];
  }) => Promise<{ done: number; total: number; bytes: number }>;
  download: (o: {
    sura: number;
    base: string;
    files: { name: string; size: number }[];
  }) => Promise<void>;
  cancel: (o: { sura: number }) => Promise<void>;
  remove: (o: { sura: number }) => Promise<void>;
  play: (o: {
    sura: number;
    title: string;
    names: string[];
    index: number;
  }) => Promise<void>;
  control: (o: {
    action: "pause" | "resume" | "next" | "prev" | "stop";
  }) => Promise<void>;
  playbackState: () => Promise<{
    sura: number;
    index: number;
    count: number;
    state: string;
  }>;
  addListener: (name: string, cb: (e: never) => void) => Promise<Listener>;
};

const plugin = registerPlugin<TafsirBridge>("TafsirAudio");

function bridge(): TafsirBridge | null {
  const override = (globalThis as { __wardiTafsirBridge?: TafsirBridge })
    .__wardiTafsirBridge;
  if (override) return override;
  return Capacitor.isNativePlatform() ? plugin : null;
}

export function tafsirAudioAvailable(surah: number): boolean {
  return bridge() !== null && tafsirFilesForSurah(surah) !== null;
}

export type TafsirPhase =
  "checking" | "idle" | "downloading" | "ready" | "error";
export type TafsirPlay = {
  state: "stopped" | "playing" | "paused" | "ended" | "error";
  index: number;
  count: number;
};

export function formatMb(bytes: number): string {
  const mb = bytes / 1_000_000;
  return mb < 10 ? mb.toFixed(1) : String(Math.round(mb));
}

export function useTafsirAudio(surah: number, title: string) {
  const [phase, setPhase] = useState<TafsirPhase>("checking");
  const [bytes, setBytes] = useState(0);
  const [errorMsg, setErrorMsg] = useState("");
  const [play, setPlay] = useState<TafsirPlay>({
    state: "stopped",
    index: 0,
    count: 0,
  });
  const total = tafsirTotalBytes(surah);

  const list = useCallback(
    () =>
      (tafsirFilesForSurah(surah) ?? []).map(([name, size]) => ({
        name,
        size,
      })),
    [surah],
  );

  useEffect(() => {
    const b = bridge();
    if (!b || !tafsirFilesForSurah(surah)) return;
    let alive = true;
    const removers: Listener[] = [];
    void (async () => {
      try {
        const st = await b.status({ sura: surah, files: list() });
        if (!alive) return;
        setBytes(st.bytes);
        setPhase(st.total > 0 && st.done === st.total ? "ready" : "idle");
        const ps = await b.playbackState();
        if (
          alive &&
          ps.sura === surah &&
          (ps.state === "playing" || ps.state === "paused")
        ) {
          setPlay({
            state: ps.state as TafsirPlay["state"],
            index: ps.index,
            count: ps.count,
          });
        }
      } catch {
        if (alive) setPhase("idle");
      }
      const l1 = await b.addListener("tafsirProgress", ((e: {
        sura: number;
        bytes: number;
        state: string;
        message: string;
      }) => {
        if (e.sura !== surah) return;
        setBytes(e.bytes);
        if (e.state === "downloading") setPhase("downloading");
        else if (e.state === "done") setPhase("ready");
        else if (e.state === "canceled") setPhase("idle");
        else if (e.state === "error") {
          setErrorMsg(e.message);
          setPhase("error");
        }
      }) as (e: never) => void);
      const l2 = await b.addListener("tafsirPlayback", ((e: {
        sura: number;
        index: number;
        count: number;
        state: string;
      }) => {
        if (e.sura !== surah) return;
        setPlay({
          state: e.state as TafsirPlay["state"],
          index: e.index,
          count: e.count,
        });
      }) as (e: never) => void);
      if (alive) removers.push(l1, l2);
      else {
        void l1.remove();
        void l2.remove();
      }
    })();
    return () => {
      alive = false;
      removers.forEach((r) => void r.remove());
    };
  }, [surah, list]);

  const download = useCallback(async () => {
    const b = bridge();
    if (!b) return;
    setErrorMsg("");
    setBytes(0);
    setPhase("downloading");
    try {
      await b.download({ sura: surah, base: TAFSIR_AUDIO_BASE, files: list() });
    } catch (e) {
      setErrorMsg(String((e as Error)?.message ?? e));
      setPhase("error");
    }
  }, [surah, list]);

  const cancel = useCallback(async () => {
    await bridge()?.cancel({ sura: surah });
  }, [surah]);

  const remove = useCallback(async () => {
    await bridge()?.remove({ sura: surah });
    setBytes(0);
    setPhase("idle");
    setPlay({ state: "stopped", index: 0, count: 0 });
  }, [surah]);

  const start = useCallback(async () => {
    const b = bridge();
    if (!b) return;
    try {
      // Android 13+ hides the playback notification until this is granted.
      const { LocalNotifications } =
        await import("@capacitor/local-notifications");
      const perm = await LocalNotifications.checkPermissions();
      if (
        perm.display === "prompt" ||
        perm.display === "prompt-with-rationale"
      ) {
        await LocalNotifications.requestPermissions();
      }
    } catch {
      /* playback still works without the notification permission */
    }
    try {
      await b.play({
        sura: surah,
        title,
        names: (tafsirFilesForSurah(surah) ?? []).map((f) => f[0]),
        index: 0,
      });
    } catch (e) {
      // A file went missing: show it as not downloaded so he can fetch it again.
      setErrorMsg(String((e as Error)?.message ?? e));
      setPhase("error");
    }
  }, [surah, title]);

  const control = useCallback(
    async (action: "pause" | "resume" | "next" | "prev" | "stop") => {
      await bridge()?.control({ action });
    },
    [],
  );

  return {
    phase,
    bytes,
    total,
    errorMsg,
    play,
    download,
    cancel,
    remove,
    start,
    control,
    gap: TAFSIR_AUDIO_GAPS[surah] ?? null,
  };
}
