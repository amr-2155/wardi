"use client";

import { Archive, Bell, BookOpen, CalendarRange, Check, ChevronDown, ChevronLeft, Clock3, Database, Download, Music, Palette, Share2, Trash2, TrendingUp, Upload, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Card, NumberField, SegmentControl } from "@/components/ui";
import {
  audioCacheStats,
  clearAudioCache,
  surahCacheInfo,
  removeSurahFromCache,
} from "@/lib/audio/cache";
import { SURAH_DATA } from "@/lib/audio/quran-com";
import { formatLocaleDate, formatLocaleShort, useLocale } from "@/lib/locale";
import { useAccent, type AccentId } from "@/lib/accent";
import { ADHKAR_CLIP_RECITERS, adhkarClipCount } from "@/lib/audio/adhkarClips";
import type { ThemeMode } from "@/lib/types";
import { currentPlanIndex, planTimeline } from "@/lib/ward";
import type { WardData } from "@/hooks/useWardData";
import type { ImportPlan, ImportRejectionCode } from "@/lib/backup";
import { saveBackupNatively, shareBackupNatively } from "@/lib/nativeBackup";

/**
 * Honest, specific rejection text. Never a generic "success".
 *
 * Each code maps to its own key so the message stays specific in both
 * languages; `settings.importError` ("Invalid file") is deliberately too
 * generic to stand in for these.
 */
const IMPORT_ERROR_KEYS: Record<ImportRejectionCode, string> = {
  "not-json": "settings.importCode.notJson",
  "not-object": "settings.importCode.notObject",
  "wrong-app": "settings.importCode.wrongApp",
  "unsupported-version": "settings.importCode.unsupportedVersion",
  "invalid-settings": "settings.importCode.invalidSettings",
  "invalid-history": "settings.importCode.invalidHistory",
  "invalid-progress": "settings.importCode.invalidProgress",
  "invalid-snapshot": "settings.importCode.invalidSnapshot",
};

/** Native language names, shown in both languages by convention. */
const LANGUAGES = [
  { value: "ar" as const, label: "العربية" },
  { value: "en" as const, label: "English" },
];

/**
 * The four themes, drawn as small screens rather than dots: the swatch strip
 * and the dots are the palette's own colours, so the choice is visible before
 * it is applied. The fourth card is the dark mode; the other three are light
 * palettes.
 */
type PaletteCard = {
  id: AccentId | "night" | "black";
  nameKey: string;
  hintKey: string;
  page: string;
  card: string;
  line: string;
  accent: string;
  dots: string[];
};

const PALETTES: PaletteCard[] = [
  {
    id: "rose",
    nameKey: "settings.paletteRose",
    hintKey: "settings.paletteRoseHint",
    page: "#f4deda",
    card: "#faf3ea",
    line: "#efd9d5",
    accent: "#8c3a55",
    dots: ["#faf3ea", "#f0dcd6", "#e0b7bb", "#8c3a55"],
  },
  {
    id: "mauve",
    nameKey: "settings.paletteMauve",
    hintKey: "settings.paletteMauveHint",
    page: "#cbd1e8",
    card: "#f1eef8",
    line: "#e4e2f2",
    accent: "#5b4b96",
    dots: ["#f1eef8", "#e4e2f2", "#ceddf6", "#463a78"],
  },
  {
    id: "olive",
    nameKey: "settings.paletteOlive",
    hintKey: "settings.paletteOliveHint",
    page: "#d3d8c0",
    card: "#f5f3e7",
    line: "#e9e8d8",
    accent: "#4c5a33",
    dots: ["#f5f3e7", "#e9e8d8", "#f2e6c4", "#3a4626"],
  },
  {
    /* Charcoal: a dark palette rather than a mode, so it carries its own
       tokens and the reader can keep it with the night switch either way. */
    id: "charcoal",
    nameKey: "settings.paletteCharcoal",
    hintKey: "settings.paletteCharcoalHint",
    page: "#1b1917",
    card: "#232120",
    line: "#353130",
    accent: "#e8c9a0",
    dots: ["#232120", "#353130", "#e8c9a0", "#f2ece3"],
  },
  {
    id: "night",
    nameKey: "settings.paletteNight",
    hintKey: "settings.paletteNightHint",
    page: "#242d43",
    card: "#323d55",
    line: "#3d4863",
    accent: "#91a7e5",
    dots: ["#323d55", "#4a5f96", "#91a7e5", "#eef1fa"],
  },
  {
    /* Pure black for AMOLED screens: the page is #000, the cards a hair above
       it, and the palette's own accent still carries the buttons. */
    id: "black",
    nameKey: "settings.paletteBlack",
    hintKey: "settings.paletteBlackHint",
    page: "#000000",
    card: "#0d0d0f",
    line: "#1b1b20",
    accent: "#c9a86b",
    dots: ["#0d0d0f", "#1b1b20", "#c9a86b", "#f2f2f5"],
  },
];

/** Surahs whose every verse is in the audio cache (whole-surah downloads). */
function listDownloadedSurahs(): { number: number; name: string; sizeMb: string }[] {
  return SURAH_DATA.filter((s) => {
    /* Aggregate across reciters on purpose: Settings is about freeing
       storage, so it counts every reciter's copies of the surah. */
    const info = surahCacheInfo(s.number);
    return s.ayahCount > 0 && info.count >= s.ayahCount;
  }).map((s) => ({
    number: s.number,
    name: s.name,
    sizeMb: (surahCacheInfo(s.number).bytes / 1048576).toFixed(1),
  }));
}

export function SettingsView({
  data,
  onOpenPrayer,
}: {
  data: WardData;
  /* Prayer and reminder settings moved to the prayer screen; this tab keeps a
     single door to them instead of a second copy of every switch. */
  onOpenPrayer: () => void;
  /* Bumped when the Library's plan row is pressed: the plan lives in this
     screen, so arriving here must land on it instead of at the top. */
}) {
  const { t, locale, setLocale } = useLocale();
  const [accent, setAccent] = useAccent();
  const fileRef = useRef<HTMLInputElement>(null);
  /** null = idle, "applied" = done, or a rejection code. */
  const [importStatus, setImportStatus] = useState<"applied" | ImportRejectionCode | null>(null);
  /** A validated plan awaiting the user's explicit confirmation. */
  const [pending, setPending] = useState<ImportPlan | null>(null);
  const [audioStats, setAudioStats] = useState(() => audioCacheStats());
  const [clearedAudio, setClearedAudio] = useState(false);
  /** Where the last export landed, or a failure flag. The Android WebView has
      no download handler, so the file is written natively there and this line
      tells the user where to find it. */
  const [exportPath, setExportPath] = useState<string | null>(null);
  const [exportFailed, setExportFailed] = useState(false);
  /** Result of the last share attempt, so the line under it is never a lie. */
  const [shareStatus, setShareStatus] = useState<"opened" | "failed" | null>(null);
  const [downloads, setDownloads] = useState(listDownloadedSurahs);
  /** Automatic-backup feedback: the copy happens on its own, so this button
      exists to take one now rather than to be the only way to get one. */
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupDone, setBackupDone] = useState(false);
  const auto = data.settings.autoIncrease;
  const steps = planTimeline(data.settings, 12);
  const currentIndex = currentPlanIndex(data.settings, data.today);

  const refreshAudioState = () => {
    setAudioStats(audioCacheStats());
    setDownloads(listDownloadedSurahs());
  };

  const handleClearAudioCache = () => {
    void clearAudioCache().then(() => {
      refreshAudioState();
      setClearedAudio(true);
      window.setTimeout(() => setClearedAudio(false), 2000);
    });
  };

  const handleRemoveDownload = (surah: number) => {
    void removeSurahFromCache(surah).then(refreshAudioState); // all reciters: freeing storage
  };

  const handleBackupNow = async () => {
    if (backupBusy) return;
    setBackupBusy(true);
    setBackupDone(false);
    try {
      const outcome = await data.backupNow();
      setBackupDone(outcome.ran);
      if (outcome.ran) {
        window.setTimeout(() => setBackupDone(false), 3000);
      }
    } finally {
      setBackupBusy(false);
    }
  };

  const handleExport = async () => {
    const name = `wardi-backup-${data.today}.json`;
    const json = data.exportJSON();
    setExportFailed(false);
    setExportPath(null);
    // On the phone the file is written into Downloads by the native plugin:
    // a blob download link does nothing inside the WebView.
    const where = await saveBackupNatively(name, json);
    if (where) {
      setExportPath(where);
      return;
    }
    try {
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
      setExportPath(name);
    } catch {
      setExportFailed(true);
    }
  };

  /**
   * Share the backup off the device: Android's share sheet, so Drive, WhatsApp
   * or mail can take it. The same bytes as the export, written by the native
   * plugin into the app cache and shared through the FileProvider.
   */
  const handleShare = async () => {
    setShareStatus(null);
    const name = `wardi-backup-${data.today}.json`;
    const ok = await shareBackupNatively(name, data.exportJSON());
    setShareStatus(ok ? "opened" : "failed");
  };

  /* Phase 1: parse + validate only. Nothing is written here, so a bad file
     cannot touch existing data. A valid file produces a plan to confirm. */
  const handleImportFile = async (file: File) => {
    const text = await file.text();
    const result = data.previewImport(text);
    if (result.ok) {
      setPending(result);
      setImportStatus(null);
    } else {
      setPending(null);
      setImportStatus(result.code);
    }
  };

  /* Phase 2: the user confirmed, so apply the already-validated plan. */
  const handleConfirmImport = () => {
    if (!pending) return;
    const ok = data.confirmImport(pending);
    setPending(null);
    setImportStatus(ok ? "applied" : "invalid-snapshot");
  };

  return (
    <div className="mx-auto min-h-dvh w-full max-w-lg px-5 pb-32 pt-6">
      {/* The rule sits under the title's last line; at this size the Arabic
          descenders hang below the line box, so the title carries its own
          bottom padding instead of letting the gold line strike through it. */}
      <h2 className="text-2xl font-black pb-1.5">{t("settings.title")}</h2>
      <span aria-hidden className="wardi-rule-gold mt-2" />

      <SettingsSection
        title={t("settings.secAudio")}
        subtitle={t("settings.subAudio")}
        icon={<Volume2 size={17} strokeWidth={2.4} />}
        defaultOpen
      >
<SettingsGroup title={t("settings.audioCache.section")} icon={<Download size={15} strokeWidth={2.4} />}>
        <Card className="p-4">
          <div className="card-title flex items-center gap-2">
            <Music size={16} className="text-gold-strong" />
            {t("settings.audioCache.title")}
          </div>
          <p className="mt-1 text-[12.5px] leading-[1.6] text-muted">
            {t("settings.audioCache.desc")}
          </p>
          <p className="mt-2 text-[12.5px] font-normal text-muted">
            {audioStats.count === 0
              ? t("settings.audioCache.empty")
              : t("settings.audioCache.stats", {
                  count: audioStats.count,
                  size: (audioStats.bytes / 1048576).toFixed(1),
                })}
          </p>
          {downloads.length > 0 && (
            <div className="mt-3 space-y-1.5 border-t border-line pt-3">
              <p className="text-[11px] font-black text-muted">
                {t("settings.audioCache.downloads")}
              </p>
              {downloads.map((d) => (
                <div
                  key={d.number}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="text-xs font-bold">{d.name}</span>
                  <span className="flex items-center gap-2 text-[11px] font-black text-gold-strong">
                    {t("audio.downloadedSize", { size: d.sizeMb })}
                    <button
                      type="button"
                      onClick={() => handleRemoveDownload(d.number)}
                      aria-label={`${t("audio.deleteDownload")} ${d.name}`}
                      title={t("audio.deleteDownload")}
                      className="text-danger transition active:scale-95"
                    >
                      <Trash2 size={13} />
                    </button>
                  </span>
                </div>
              ))}
            </div>
          )}
          {audioStats.count > 0 && (
            <button
              type="button"
              onClick={handleClearAudioCache}
              className="mt-3 flex h-10 items-center gap-2 rounded-xl border border-danger/40 bg-danger-soft px-3 text-xs font-black text-danger transition active:scale-[0.98]"
            >
              <Trash2 size={14} />
              {clearedAudio
                ? t("settings.audioCache.cleared")
                : t("settings.audioCache.clear")}
            </button>
          )}
        </Card>
      </SettingsGroup>
<SettingsGroup title={t("settings.secAdhkarVoices")} icon={<Music size={15} strokeWidth={2.4} />}>
        <Card className="space-y-2 p-4">
          {(["alafasy", "shuwayir"] as const).map((id) => {
            const r = ADHKAR_CLIP_RECITERS[id];
            return (
              <div key={id} className="flex items-start gap-2">
                <Music size={14} className="mt-0.5 shrink-0 text-gold-strong" />
                <div className="min-w-0">
                  <p className="text-[12px] font-bold text-ink">
                    {locale === "ar" ? r.nameAr : r.nameEn}
                  </p>
                </div>
              </div>
            );
          })}
          <p className="border-t border-line pt-2 text-[10.5px] leading-relaxed text-muted">
            {t("settings.adhkarVoicesNote", { n: adhkarClipCount() })}
          </p>
        </Card>
      </SettingsGroup>
      </SettingsSection>

      <SettingsSection
        title={t("settings.secDisplay")}
        subtitle={t("settings.subDisplay")}
        icon={<Palette size={17} strokeWidth={2.4} />}
      >

<SettingsGroup title={t("settings.secLook")} icon={<Palette size={15} strokeWidth={2.4} />}>
        <Card className="p-4">
          <div className="mb-3 card-title flex items-center gap-2">
            <Palette size={16} className="text-gold-strong" />
            {t("settings.appearance")}
          </div>
          <SegmentControl<ThemeMode>
            options={[
              { value: "light", label: t("settings.themeLight") },
              { value: "dark", label: t("settings.themeDark") },
              { value: "system", label: t("settings.themeSystem") },
            ]}
            value={data.settings.theme}
            onChange={(theme) => data.applyTheme(theme)}
          />
          <div className="mt-4 border-t border-line pt-4">
            <p className="mb-1 text-[11px] font-bold text-muted">{t("settings.palette")}</p>
            <p className="mb-3 text-[10.5px] leading-relaxed text-muted/80">
              {t("settings.paletteHint")}
            </p>
            <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label={t("settings.palette")}>
              {PALETTES.map((p) => {
                const isNight = p.id === "night";
                const isBlack = p.id === "black";
                const selected = isBlack
                  ? data.settings.theme === "black"
                  : isNight
                    ? data.settings.theme === "dark"
                    : accent === p.id && data.settings.theme !== "dark" && data.settings.theme !== "black";
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={t(p.nameKey)}
                    onClick={() => {
                      if (isBlack) {
                        data.applyTheme("black");
                      } else if (isNight) {
                        data.applyTheme("dark");
                      } else {
                        setAccent(p.id as AccentId);
                        data.applyTheme("light");
                      }
                    }}
                    className="palette-card relative overflow-hidden rounded-2xl p-1.5 text-start"
                    style={{ backgroundColor: p.page }}
                  >
                    <span className="block rounded-xl p-2" style={{ backgroundColor: p.card }}>
                      <span className="mb-1 block h-1.5 w-3/4 rounded-full" style={{ backgroundColor: p.line }} />
                      <span className="mb-2 block h-1.5 w-1/2 rounded-full" style={{ backgroundColor: p.line }} />
                      <span
                        className="block h-6 rounded-lg"
                        style={{ background: `linear-gradient(90deg, ${p.dots.join(", ")})` }}
                      />
                      <span className="mt-2 flex gap-1">
                        {p.dots.map((d, i) => (
                          <span key={i} className="h-1.5 flex-1 rounded-full" style={{ backgroundColor: d }} />
                        ))}
                      </span>
                    </span>
                    <span className="mt-1.5 block px-1 pb-0.5">
                      <span className="block text-[13px] font-black" style={{ color: p.accent }}>
                        {t(p.nameKey)}
                      </span>
                      <span className="block text-[10px] leading-snug text-muted">{t(p.hintKey)}</span>
                    </span>
                    {selected && (
                      <span
                        className="absolute end-2 top-2 flex h-5 w-5 items-center justify-center rounded-full text-white shadow-sm"
                        style={{ backgroundColor: p.accent }}
                      >
                        <Check size={12} strokeWidth={3} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => data.applyTheme(data.settings.theme === "system" ? "light" : "system")}
              aria-pressed={data.settings.theme === "system"}
              className={`mt-2.5 flex w-full items-center justify-between rounded-2xl border px-3 py-2.5 text-start transition active:scale-[0.99] ${
                data.settings.theme === "system" ? "border-primary/40 bg-primary-soft" : "border-line bg-surface"
              }`}
            >
              <span className="text-[11.5px] font-bold text-ink">{t("settings.paletteAuto")}</span>
              <span className="text-[10px] text-muted">{t("settings.paletteAutoHint")}</span>
            </button>
          </div>
        </Card>

        <Card className="mt-3 p-4">
          <p className="mb-2.5 text-[11px] font-bold text-muted">{t("settings.language")}</p>
          <SegmentControl
            options={LANGUAGES}
            value={locale}
            onChange={setLocale}
          />
        </Card>
      </SettingsGroup>
<SettingsGroup title={t("settings.dataSection")} icon={<Database size={15} strokeWidth={2.4} />}>
        <Card className="space-y-3 p-4">
          {/* The app writes this copy itself, so the line reports what exists
              on the device rather than asking the reader to remember a step. */}
          <div className="rounded-2xl border border-line bg-surface-2 px-3 py-2.5">
            <p className="text-[11.5px] font-bold text-ink">{t("settings.autoBackupTitle")}</p>
            <p className="mt-1 text-[10.5px] leading-4 text-muted">
              {data.lastBackupAt
                ? t("settings.autoBackupLast", {
                    when: formatLocaleDate(
                      locale,
                      `${new Date(data.lastBackupAt).getFullYear()}-${String(
                        new Date(data.lastBackupAt).getMonth() + 1
                      ).padStart(2, "0")}-${String(new Date(data.lastBackupAt).getDate()).padStart(2, "0")}`
                    ),
                  })
                : t("settings.autoBackupNever")}
            </p>
            <button
              type="button"
              onClick={() => void handleBackupNow()}
              className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-surface text-[11px] font-bold text-ink transition active:scale-[0.98]"
            >
              <Archive size={15} /> {backupBusy ? t("settings.backupWorking") : t("settings.backupNow")}
            </button>
            {backupDone && (
              <p className="mt-2 text-center text-[10.5px] font-bold text-muted">
                {t("settings.backupDone")}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleExport()}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-surface-2 text-xs font-bold transition active:scale-[0.98]"
          >
            <Download size={16} /> {t("settings.export")}
          </button>
          {exportPath && (
            <p className="mt-2 text-center text-[11px] font-bold text-muted">
              {t("settings.exportSaved", { path: exportPath })}
            </p>
          )}
          {exportFailed && (
            <p className="mt-2 text-center text-[11px] font-bold text-danger">
              {t("settings.exportFailed")}
            </p>
          )}
          {/* Sharing needs the native plugin; the button appears once an
              export has actually produced a file on this device. */}
          {exportPath && exportPath.includes("/") && (
            <>
              <button
                type="button"
                onClick={() => void handleShare()}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-surface-2 text-xs font-bold transition active:scale-[0.98]"
              >
                <Share2 size={16} /> {t("settings.shareBackup")}
              </button>
              {shareStatus === "opened" && (
                <p className="mt-2 text-center text-[11px] font-bold text-muted">
                  {t("settings.shareOpened")}
                </p>
              )}
              {shareStatus === "failed" && (
                <p className="mt-2 text-center text-[11px] font-bold text-danger">
                  {t("settings.shareFailed")}
                </p>
              )}
            </>
          )}
          <button
            type="button"
            onClick={() => {
              setImportStatus(null);
              setPending(null);
              fileRef.current?.click();
            }}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-surface-2 text-xs font-bold transition active:scale-[0.98]"
          >
            <Upload size={16} /> {t("settings.import")}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleImportFile(file);
              e.target.value = "";
            }}
          />

          {/* Overwrite confirmation — nothing is written until this is accepted. */}
          {pending && (
            <div className="space-y-3 rounded-2xl border border-danger/25 bg-danger-soft p-4">
              <p className="text-[12px] font-bold leading-relaxed text-danger">
                {t("settings.importConfirm.warning")}
              </p>
              <ul className="space-y-1 text-[10px] text-muted">
                <li>
                  {t("settings.importConfirm.historyEntries", {
                    n: pending.summary.historyEntries,
                  })}
                </li>
                <li>
                  {t("settings.importConfirm.khatmaNumber", {
                    n: pending.summary.khatmaNumber,
                  })}
                </li>
                <li>
                  {t("settings.importConfirm.categories", {
                    n: pending.categories.length,
                  })}
                </li>
                {pending.summary.exportedAt && (
                  <li>
                    {t("settings.importConfirm.exportedAt", {
                      date: pending.summary.exportedAt.slice(0, 10),
                    })}
                  </li>
                )}
              </ul>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleConfirmImport}
                  className="h-10 flex-1 rounded-xl bg-danger text-[11px] font-bold text-white transition active:scale-[0.98]"
                >
                  {t("settings.importConfirm.accept")}
                </button>
                <button
                  type="button"
                  onClick={() => setPending(null)}
                  className="h-10 flex-1 rounded-xl bg-surface-2 text-[11px] font-bold transition active:scale-[0.98]"
                >
                  {t("ui.cancel")}
                </button>
              </div>
            </div>
          )}

          {importStatus === "applied" && (
            <p className="text-center text-[11px] font-bold text-success">
              {t("settings.importSuccess")}
            </p>
          )}
          {importStatus !== null && importStatus !== "applied" && (
            <p className="text-center text-[11px] font-bold text-danger">
              {t(IMPORT_ERROR_KEYS[importStatus])}
            </p>
          )}
          <div className="flex items-center gap-2 border-t border-line pt-3 text-[10px] text-muted">
            <Database size={13} />
            {t("settings.dataNote")}
          </div>
        </Card>

        {/* DANGER */}
        <Card className="mt-3 border border-danger/20 p-4">
          <div className="mb-3 card-title flex items-center gap-2 text-danger">
            <Trash2 size={16} />
            {t("settings.dangerZone")}
          </div>
          <button
            type="button"
            onClick={data.resetApp}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-danger-soft text-xs font-bold text-danger transition active:scale-[0.98]"
          >
            <Trash2 size={16} /> {t("settings.deleteAll")}
          </button>
        </Card>
      </SettingsGroup>
      </SettingsSection>

      <SettingsSection
        title={t("settings.secReminders")}
        subtitle={t("settings.subReminders")}
        icon={<Bell size={17} strokeWidth={2.4} />}
      >
<SettingsGroup title={t("settings.secPrayer")} icon={<Clock3 size={15} strokeWidth={2.4} />}>
        <button
          type="button"
          onClick={onOpenPrayer}
          className="flex w-full items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3.5 text-start transition active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-ink">
            <Clock3 size={17} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="card-title block">{t("settings.openPrayer")}</span>
            <span className="mt-0.5 block text-[12px] text-muted">{t("settings.openPrayerHint")}</span>
          </span>
          <ChevronLeft size={16} className="shrink-0 text-muted ltr:rotate-180" />
        </button>
      </SettingsGroup>
      </SettingsSection>


      <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-[10px] text-muted">
        <BookOpen size={12} className="text-gold-strong" />
        {t("settings.about")}
      </p>
      {/* Licence line, kept small and out of the way: the Maadi adhan recording
          is CC BY 4.0, which requires naming its author wherever it ships. */}
      <p className="mt-2 px-4 text-center text-[9px] leading-4 text-muted/80">
        {t("settings.creditMaadi")}
      </p>
    </div>
  );
}

/**
 * Compact half-width toggle cell for the ward-growth options. The whole cell
 * is the switch: tapping flips the option, the mini switch mirrors the same
 * track/knob styling as the shared Toggle, and the enabled state tints the
 * cell so the two states read at a glance. Sub-settings for enabled options
 * unfold under the grid in the card above.
 */
export function GrowthCell({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  description?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`flex flex-col gap-1.5 rounded-2xl border px-2.5 py-2 text-start transition active:scale-[0.98] ${
        checked ? "border-primary/40 bg-primary-soft" : "border-line bg-surface-2/60"
      }`}
    >
      <span className="flex w-full items-center justify-between gap-2">
        <span className="text-[12px] font-black leading-4">{label}</span>
        <span
          className={`flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors ${
            checked ? "bg-primary" : "bg-surface-3"
          }`}
        >
          <span
            className={`h-3 w-3 rounded-full bg-white shadow transition-all ${
              checked ? "ms-auto" : ""
            }`}
          />
        </span>
      </span>
      {description && <span className="block text-[9px] leading-3.5 text-muted">{description}</span>}
    </button>
  );
}

/**
 * One collapsible settings group. The settings page grew past five screens of
 * scrolling, so each group collapses to a titled row; the ward group (the one
 * changed most often) starts open.
 */
function SettingsSection({
  title,
  subtitle,
  icon,
  defaultOpen = false,
  children,
}: {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="mt-3 border-t border-line/60 pt-3 first:mt-0 first:border-t-0 first:pt-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 rounded-2xl bg-surface-2 px-4 py-3 text-start transition active:scale-[0.99]"
      >
        {icon && (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gold-soft text-gold-strong">
            {icon}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-black">{title}</span>
          {subtitle && (
            <span className="mt-0.5 block truncate text-[11px] font-bold text-muted">{subtitle}</span>
          )}
        </span>
        <ChevronDown
          size={17}
          className={"shrink-0 text-muted transition-transform duration-200 " + (open ? "rotate-180" : "")}
        />
      </button>
      {/* The open section's content used to float straight on the page while
          its own header was a card, so an expanded section read as a header
          followed by loose text. The wrapper gives it the same surface. */}
      {open && (
        <div className="settings-flat mt-2 animate-fade-up rounded-[20px] bg-surface-2/60 p-2.5">
          {children}
        </div>
      )}
    </section>
  );
}

/* A titled group inside a section: always open, one small heading. */
export function SettingsGroup({
  title,
  icon,
  children,
}: {
  title: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="mt-4 first:mt-0">
      <p className="mb-2 flex items-center gap-1.5 px-1 text-[11px] font-black text-muted">
        {icon}
        {title}
      </p>
      {children}
    </div>
  );
}
