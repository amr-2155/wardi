"use client";

import { Bookmark, Copy, ExternalLink, Share2, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import { useLocale } from "@/lib/locale";
import { highlightSegments } from "@/lib/quran/highlight";
import type { RelatedAyah, RelationType } from "@/lib/quran/types";
import { DATASET_META } from "@/lib/quran/store";

/**
 * Relation badge keys, resolved through `t()` at render time.
 *
 * The Arabic text that used to be inlined here was byte-identical to
 * `quranRelation.*`, so the dictionary now owns it and the English side stops
 * being a hardcoded-Arabic-only label.
 */
export const RELATION_LABEL_KEYS: Record<RelationType, string> = {
  theme: "quranRelation.theme",
  topic: "quranRelation.topic",
  similar_context: "quranRelation.similar_context",
  same_concept: "quranRelation.same_concept",
  related_story: "quranRelation.related_story",
  related_dua: "quranRelation.related_dua",
  related_warning: "quranRelation.related_warning",
  related_promise: "quranRelation.related_promise",
  related_attribute: "quranRelation.related_attribute",
};

export function SurahBadge({ name, count }: { name: string; count?: number }) {
  return (
    <div className="flex items-center gap-2">
      <span className="rounded-full bg-primary-soft px-3 py-1 text-[11px] font-black text-primary-ink">
        {name}
      </span>
      {typeof count === "number" && <span className="text-[10px] font-bold text-muted">{count}</span>}
    </div>
  );
}

export function VerseText({
  text,
  className = "text-xl sm:text-2xl leading-[2.3]",
  highlight,
}: {
  text: string;
  className?: string;
  /**
   * The text the reader typed. When given, the matched run is marked so a
   * result shows why it matched instead of asking them to scan the verse for
   * the word they just typed. Marking never changes the text itself: the
   * segments are the same characters, only wrapped.
   */
  highlight?: string;
}) {
  if (!highlight || !highlight.trim()) {
    return <p className={`font-quran ${className}`}>{text}</p>;
  }
  return (
    <p className={`font-quran ${className}`}>
      {highlightSegments(text, highlight).map((seg, i) =>
        seg.hit ? (
          <mark
            key={i}
            /* A highlighter band along the baseline, not a box: a full inline
               background on Quranic text swallows the harakat above the
               letters. */
            className="bg-transparent text-inherit shadow-[inset_0_-0.42em_0_var(--gold-soft)]"
          >
            {seg.t}
          </mark>
        ) : (
          <span key={i}>{seg.t}</span>
        )
      )}
    </p>
  );
}

export function AyahMetaFooter() {
  const { t } = useLocale();
  return (
    <div className="mt-4 flex items-center gap-2 rounded-2xl border border-line bg-surface-2 p-3 text-[10px] text-muted">
      <ShieldCheck size={14} className="shrink-0 text-success" />
      <p>
        {t("quran.verified", {
          source: DATASET_META.source,
          /* LRI/PDI isolates keep the ISO date in LTR order. Without them the
             surrounding Arabic flips 2026-08-10 into 10-08-2026 on screen. */
          date: `\u2066${DATASET_META.verificationDate}\u2069`,
        })}
      </p>
    </div>
  );
}

export function AyahActionBar({
  isBookmarked,
  onToggleBookmark,
  onCopy,
  onShare,
}: {
  isBookmarked: boolean;
  onToggleBookmark: () => void;
  onCopy: () => void;
  onShare: () => void;
}) {
  const { t } = useLocale();
  return (
    <div className="flex items-center gap-2">
      <ActionButton label={t("quran.bookmark")} active={isBookmarked} onClick={onToggleBookmark}>
        <Bookmark size={16} fill={isBookmarked ? "currentColor" : "none"} />
      </ActionButton>
      <ActionButton label={t("quran.copy")} onClick={onCopy}>
        <Copy size={16} />
      </ActionButton>
      <ActionButton label={t("quran.share")} onClick={onShare}>
        <Share2 size={16} />
      </ActionButton>
    </div>
  );
}

export function ActionButton({
  label,
  onClick,
  active = false,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex h-10 flex-1 items-center justify-center gap-1.5 rounded-2xl border text-[11px] font-bold transition active:scale-95 ${
        active
          ? "border-gold/50 bg-gold-soft text-gold-strong"
          : "border-line bg-surface text-ink"
      }`}
    >
      {children}
      {label}
    </button>
  );
}

export function RelatedItem({
  related,
  onOpen,
}: {
  related: RelatedAyah;
onOpen: (ayahId: string) => void;
  }) {
  const { t } = useLocale();
  return (
      <button
        type="button"
        onClick={() => onOpen(related.ayah)}
        className="w-full rounded-2xl border border-line bg-surface p-3 text-end transition active:scale-[0.99]"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="rounded-full bg-primary-soft px-2.5 py-0.5 text-[10px] font-black text-primary-ink">
            {t(RELATION_LABEL_KEYS[related.relationType])}
          </span>
        <ExternalLink size={13} className="text-muted" />
      </div>
      <p className="mt-2 font-quran text-base leading-[2]">{related.reason}</p>
      <p className="mt-1.5 text-[10px] text-muted">
        {related.ayah} · {related.source}
      </p>
    </button>
  );
}
