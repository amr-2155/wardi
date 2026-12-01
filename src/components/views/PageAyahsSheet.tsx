"use client";

import { Bookmark } from "lucide-react";
import { useMemo, useState } from "react";
import { Sheet } from "@/components/ui";
import { useLocale } from "@/lib/locale";
import type { QuranData } from "@/hooks/useQuran";
import { pageAyahs } from "@/lib/quran/mushaf";
import { AyahActionsSheet } from "@/components/views/AyahActionsSheet";

/**
 * The mushaf pages are raster images: the app cannot know which pixels belong
 * to which ayah without a coordinates database, and we do not ship one (yet).
 * This sheet is the honest equivalent of "tap an ayah": a long press on the
 * page (or the tools button) lists the ayahs printed on it — from the bundled
 * pagination metadata, never estimated positions.
 *
 * Round 30 (Amr asked that tapping any ayah show that ayah alone, with its
 * meanings and tafsir): tapping a row now opens the single-ayah sheet instead
 * of expanding a cramped action strip inline and hiding the tafsir behind a
 * second tap.
 */
export function PageAyahsSheet({
  open,
  onClose,
  quran,
  page,
  onOpenAyah,
}: {
  open: boolean;
  onClose: () => void;
  quran: QuranData;
  page: number | null;
  onOpenAyah?: (ayahId: string) => void;
}) {
  const { t } = useLocale();
  const [actionsFor, setActionsFor] = useState<string | null>(null);

  const list = useMemo(
    () =>
      open && page !== null && quran.dataset && quran.meta
        ? pageAyahs(quran.dataset, quran.meta, page)
        : [],
    [open, page, quran.dataset, quran.meta],
  );

  /* A page turn or a close while the sheet was up must not keep the previous
     ayah selected for the next open. */
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) setActionsFor(null);
  }

  return (
    <>
      <Sheet open={open} onClose={onClose} title={t("mushaf.pageAyahsMenu")}>
        {list.length === 0 ? (
          <p className="py-6 text-center text-[12px] font-bold text-muted">
            {t("mushaf.pageAyahsEmpty")}
          </p>
        ) : (
          <ul className="-mx-5 flex max-h-[72dvh] flex-col gap-2 overflow-y-auto px-5 pb-2">
            {list.map((a) => {
              const bookmarked = quran.isBookmarked(a.ref);
              return (
                <li key={a.ref}>
                  <button
                    type="button"
                    onClick={() => setActionsFor(a.ref)}
                    className="w-full rounded-2xl border border-line bg-surface-2/60 p-3 text-start transition active:scale-[0.99]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full bg-gold-soft px-2.5 py-0.5 text-[10px] font-black text-gold-strong">
                        {a.chapterName} · {String(a.verseNumber)}
                      </span>
                      {bookmarked && (
                        <Bookmark size={13} className="shrink-0 text-gold-strong" fill="currentColor" />
                      )}
                    </div>
                    <p className="mt-2 line-clamp-2 font-quran text-base leading-[2.1]">{a.text}</p>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Sheet>

      {/* The single-ayah sheet: this ayah alone, with its meanings and tafsir. */}
      <AyahActionsSheet
        quran={quran}
        ayahRef={actionsFor}
        onClose={() => setActionsFor(null)}
        onOpenAyah={(id) => {
          setActionsFor(null);
          onClose();
          onOpenAyah?.(id);
        }}
      />
    </>
  );
}
