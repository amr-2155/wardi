"use client";

import { useState, useEffect } from "react";
import { BottomNav } from "@/components/BottomNav";
import { MiniPlayer, OPEN_AUDIO_EVENT } from "@/components/views/audio/MiniPlayer";
import { PlayerSheet } from "@/components/views/audio/PlayerSheet";
import { TadabburSheet } from "@/components/TadabburSheet";
import { HomeView } from "@/components/views/Home";
import { LibraryView } from "@/components/views/Library";
import { HifzView } from "@/components/views/Hifz";
import { ProgressView } from "@/components/views/Progress";
import { SettingsView } from "@/components/views/Settings";
import { AyahView } from "@/components/views/Ayah";
import { MushafReaderView } from "@/components/views/MushafReader";
import { PrayerView } from "@/components/views/PrayerView";
import { AdhkarView } from "@/components/views/adhkar/AdhkarView";
import { OccasionsView } from "@/components/views/OccasionsView";
import { OnboardingOverlay } from "@/components/views/Onboarding";
import { AudioPlayerProvider } from "@/components/providers/AudioProvider";
import { ConnectivityBanner } from "@/components/ConnectivityBanner";
import { PrayerProvider } from "@/components/providers/PrayerProvider";
import { useQuran } from "@/hooks/useQuran";
import { useWardData } from "@/hooks/useWardData";
import { useLocale } from "@/lib/locale";
import { loadOnboarding } from "@/lib/onboarding";
import { globalIdOf } from "@/lib/quran/progress";
import { getLaunchScreen, onLaunchRequest } from "@/lib/widgetNavigation";
import type { FullViewId, TabId } from "@/lib/types";
import type { ReaderMode } from "@/components/SegmentedControl";

type QuranRoute = { mode: "ayah"; ayahId: string } | null;

export default function Page() {
  const { t } = useLocale();
  const data = useWardData();
  const quran = useQuran({ dailyPages: data.dailyPages, totalPages: data.settings.totalPages });
  const [tab, setTab] = useState<TabId>("home");
  /* Bumped by the MiniPlayer expand button; Library listens and opens its
     audio sub-section. */
  const [openAudioSignal, setOpenAudioSignal] = useState(0);
  /* The listening bar's expand button opens the full player over whatever
     screen is showing, instead of walking the reader into the Library. */
  const [playerOpen, setPlayerOpen] = useState(false);
  const [view, setView] = useState<FullViewId | null>(null);
  /* Remembers whether the Mushaf was opened for the full mushaf or just
     today's ward, so the reader boots in the matching mode. */
  /* Dev-only switch: ?mode=ward|quran forces the mode the reader opens in, so
     the ward-mode screens can be captured in the static preview. It is never
     written to storage and does nothing without the query string. */
  const devMushafMode = (() => {
    try {
      const m = new URLSearchParams(window.location.search).get("mode");
      return m === "ward" || m === "quran" ? (m as ReaderMode) : null;
    } catch {
      return null;
    }
  })();
  const [mushafMode, setMushafMode] = useState<ReaderMode>(devMushafMode ?? "ward");
  /* Where the memorisation plan sent him: the reader opens on that printed page
     with that ayah lit, then the target is cleared so a later open from Home
     behaves normally. */
  const [mushafTarget, setMushafTarget] = useState<{ page: number; ref: string } | null>(null);
  const [quranRoute, setQuranRoute] = useState<QuranRoute>(null);
  const [showTadabbur, setShowTadabbur] = useState(false);
  /* First-launch setup. Lazy init reads localStorage once; the overlay writes
     the seen-flag itself, so dismissing it can never reopen it. */
  const [showOnboarding, setShowOnboarding] = useState(() => !loadOnboarding().seen);

  useEffect(() => {
    const open = () => setPlayerOpen(true);
    window.addEventListener(OPEN_AUDIO_EVENT, open);
    return () => window.removeEventListener(OPEN_AUDIO_EVENT, open);
  }, []);

  /* Every screen is a full-page swap, not a route change, so the browser keeps
     the previous page's scroll offset. Without this, opening a detail screen
     from a scrolled list lands halfway down it with the title already gone. */
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [tab, view, quranRoute]);

  /* Home-screen widget deep link: a widget tap opens MainActivity with a
     `wardi_open` extra; open the prayer screen immediately. */
  useEffect(() => {
    let cancelled = false;
    void getLaunchScreen().then((screen) => {
      if (!cancelled && screen === "prayer") setView("prayer");
    });
    let remove: (() => void) | null = null;
    void onLaunchRequest(() => setView("prayer")).then((handle) => {
      if (handle) remove = handle.remove;
    });
    return () => {
      cancelled = true;
      remove?.();
    };
  }, []);

  /* A quran route opened from the Mushaf has to outrank the Mushaf itself.
     Keeping the route renderer single-sourced avoids duplicating the ayah
     screen while still letting `onBack` return to the reader underneath. */
  const renderQuranRoute = () => {
    if (quranRoute?.mode === "ayah") {
      return (
        <AyahView
          quran={quran}
          ayahId={quranRoute.ayahId}
          onBack={() => setQuranRoute(null)}
          onOpenContext={(chapterId, highlightAyah) => {
            const ref = `${chapterId}:${highlightAyah}`;
            const gid = quran.dataset ? globalIdOf(quran.dataset, ref) : null;
            const page = gid === null ? undefined : quran.meta?.pageByAyah[gid - 1];
            const firstGid = quran.dataset ? globalIdOf(quran.dataset, `${chapterId}:1`) : null;
            const chapterPage = firstGid === null ? undefined : quran.meta?.pageByAyah[firstGid - 1];
            setMushafTarget({ page: page ?? chapterPage ?? 1, ref });
            setQuranRoute(null);
            setView("mushaf");
          }}
          onOpenAyah={(ayahId) => setQuranRoute({ mode: "ayah", ayahId })}
        />
      );
    }
    return null;
  };

  /* The loading frame is the splash itself (Amr, 30 Dec 2026): the native
     video overlay plays the green film, and anything it uncovers has to be the
     same green with the same book and the same two lines — never a second
     splash in another colour. Hard-coded on purpose: the splash is one screen
     in every theme. */
  if (!data.loaded) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-5" style={{ backgroundColor: "#06100D" }}>
        <span
          className="animate-glow-pulse flex h-24 w-24 items-center justify-center rounded-[26px] text-4xl font-black"
          style={{ backgroundColor: "#C9A253", color: "#123b30" }}
        >
          و
        </span>
        <p className="text-[34px] font-black tracking-tight" style={{ color: "#F7F3E8" }}>
          {t("app.name")}
        </p>
        <p className="text-[15px] font-bold" style={{ color: "#C9A253" }}>
          {t("app.tagline")}
        </p>
      </div>
    );
  }

  return (
    <>
      <PrayerProvider>
      <ConnectivityBanner />
      <AudioPlayerProvider>
      {(() => {
        if (view === "hifz") {
          return (
            <HifzView
              quran={quran}
              onBack={() => setView(null)}
              onOpenAyah={(page, ref) => {
                setMushafMode("quran");
                setMushafTarget({ page, ref });
                setView("mushaf");
              }}
            />
          );
        }
        if (view === "mushaf") {
          const routed = renderQuranRoute();
          if (routed) return routed;
          return (
            <MushafReaderView
              data={data}
              quran={quran}
              initialPage={mushafTarget?.page ?? null}
              initialAyah={mushafTarget?.ref ?? null}
              onBack={() => {
                setMushafTarget(null);
                setView(null);
              }}
              onGoReflection={() => {
                setView(null);
                setTab("home");
                setShowTadabbur(true);
              }}
              onReview={() => {
                setView(null);
                setTab("progress");
              }}
              onOpenAyah={(ayahId) => setQuranRoute({ mode: "ayah", ayahId })}
              initialMode={mushafMode}
            />
          );
        }
        if (view === "prayer") {
          return <PrayerView onBack={() => setView(null)} data={data} />;
        }
        if (view === "adhkar") {
          return <AdhkarView onBack={() => setView(null)} />;
        }
        if (view === "occasions") {
          return <OccasionsView onBack={() => setView(null)} />;
        }
        const routed = renderQuranRoute();
        if (routed) return routed;
        return (
          <div className="relative bg-bg text-ink">
            {/* The entry animation lives on this inner wrapper, never on the
                element that holds the fixed chrome. A filled CSS animation
                leaves a transform on its element, and a transformed ancestor
                becomes the containing block for `position: fixed` children --
                that is exactly how the bottom bar and the mini player ended up
                parked at the end of the page instead of the bottom of the
                screen. Fixed chrome therefore sits outside this div. */}
            <div key={`${tab}-${view ?? ""}`} className="screen-enter">
            {/* The same star tile Home wears, at a whisper, so every tab reads
                as one material. Home draws its own, richer, canvas. */}
            {tab !== "home" && (
              <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
                <div className="wardi-app-pattern absolute inset-0" />
              </div>
            )}
            {tab === "home" && (
              <HomeView
                data={data}
                quran={quran}
                onOpen={(v, mode) => {
                  /* Stats merged into the Progress tab, Plan into Settings:
                     Home's old buttons now open those tabs directly. */
                  if (v === "stats") {
                    setTab("progress");
                    return;
                  }
                  if (v === "plan") {
                    setTab("settings");
                    return;
                  }
                  if (v === "mushaf") {
                    setMushafTarget(null);
                    const wanted = devMushafMode ?? mode;
                    if (wanted) setMushafMode(wanted);
                  }
                  setView(v);
                }}
                onOpenLibrary={() => setTab("library")}
                onOpenSettings={() => setTab("settings")}
                onOpenTadabbur={() => setShowTadabbur(true)}
                onOpenAyah={(ayahId) => setQuranRoute({ mode: "ayah", ayahId })}
              />
            )}
            {tab === "progress" && <ProgressView data={data} />}
            {tab === "library" && (
              <LibraryView
                key={openAudioSignal}
                quran={quran}
                data={data}
                onOpen={(v, mode) => {
                  /* The plan and the statistics are tabs, not screens: the
                     Library rows for them land where Home's used to. */
                  if (v === "stats") {
                    setTab("progress");
                    return;
                  }
                  if (v === "plan") {
                    setTab("progress");
                    return;
                  }
                  if (v === "mushaf") {
                    setMushafTarget(null);
                    if (mode) setMushafMode(mode);
                  }
                  setView(v);
                }}
                onOpenAyah={(ayahId) => setQuranRoute({ mode: "ayah", ayahId })}
                onOpenAyahPage={(page, ref) => {
                  setMushafMode("quran");
                  setMushafTarget({ page, ref });
                  setView("mushaf");
                }}
                onOpenDaily={() =>
                  quran.daily && setQuranRoute({ mode: "ayah", ayahId: quran.daily.ref })
                }
                openAudioSignal={openAudioSignal}
              />
            )}
            {tab === "settings" && (
              <SettingsView data={data} onOpenPrayer={() => setView("prayer")} />
            )}
            </div>
            {/* Fixed chrome: outside the animated wrapper so it pins to the
                viewport (see the note above). The mini player follows playback
                across the tab screens; it hides itself while the full player is
                on screen. */}
            {view === null && quranRoute === null && <MiniPlayer />}
            <PlayerSheet open={playerOpen} onClose={() => setPlayerOpen(false)} />
            <BottomNav active={tab} onChange={setTab} onDark={tab === "home"} />
            <TadabburSheet
              open={showTadabbur}
              onClose={() => setShowTadabbur(false)}
              quran={quran}
              onOpenAyah={(ayahId) => {
                setShowTadabbur(false);
                setQuranRoute({ mode: "ayah", ayahId });
              }}
            />
            {showOnboarding && (
              <OnboardingOverlay data={data} onDone={() => setShowOnboarding(false)} />
            )}
          </div>
        );
      })()}
    </AudioPlayerProvider>
    </PrayerProvider>
    </>
  );
}
