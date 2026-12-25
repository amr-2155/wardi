"use client";

import { useMemo } from "react";
import { useLocale } from "@/lib/locale";
import { hasAyahMarkers, parseMushafParts } from "@/lib/mushafText";

/**
 * Mushaf-style rendering for the Quran passages inside the adhkar.
 *
 * The dataset stores each passage inline, with "(1)" / "(2)" marking the end
 * of a verse. The old renderer put every verse on its own line beside a badge,
 * which reads like a table. A mushaf instead flows continuously and closes each
 * verse with a small medallion holding its number, so that is what this does.
 *
 * The splitting itself lives in `@/lib/mushafText` so it can be tested without
 * a renderer.
 */
export function VersesMushaf({
  text,
  source,
  size = "md",
  excerpt = false,
  noAyahMark = false,
}: {
  text: string;
  /** The card's source line, e.g. "القرآن الكريم — سورة البقرة (2:255)". */
  source?: string;
  /** "sm" for the card list, "md" for the recite screen. */
  size?: "sm" | "md";
  /** A quote lifted from the middle of an ayah: it is marked with ellipses and
   *  carries no ayah number, because a number would claim the ayah ends there. */
  excerpt?: boolean;
  /** Part of an ayah: the Uthmani wording is kept, the ayah medallion is not
   *  drawn, because the ayah does not end there. */
  noAyahMark?: boolean;
}) {
  const { locale } = useLocale();
  const parts = useMemo(() => parseMushafParts(text), [text]);
  /* Arabic-Indic digits, because the ayah mark is drawn by the Quran font
     around them: U+06DD followed by the number is one ornament with the number
     inside it, not a number beside a shape. */
  const digits = useMemo(
    () => new Intl.NumberFormat(locale === "ar" ? "ar-EG" : "en"),
    [locale]
  );
  /* A passage with no markers is only a quote when its source does not name a
     single ayah: a whole ayah carries its own number instead. */
  const single = /\b(\d{1,3}):(\d{1,3})\b/.exec(source ?? "");
  const markerless = !hasAyahMarkers(text);
  const quoted = excerpt || (markerless && !single && !noAyahMark);
  const tailAyah = markerless && single && !excerpt && !noAyahMark ? Number(single[2]) : null;

  return (
    <p
      dir="rtl"
      lang="ar"
      className={`break-words text-ink ${size === "sm" ? "text-dhikr" : "text-dhikr text-dhikr-quran"} text-justify`}
    >
      {quoted && <span aria-hidden>{"\u00AB\u2026 "}</span>}
      {parts.map((part, i) =>
        part.kind === "ayah" ? (
          <span key={`a-${i}`}>
            {/* U+06DD END OF AYAH, then the number: the Quran font draws the
                ornament and sets the digits inside it. The non-breaking spaces
                keep a clear gap from the last letter and stop the mark wrapping
                alone onto the next line. */}
            <span className="whitespace-nowrap">
              {"\u00A0"}
              <span className="mx-[0.12em] inline-flex h-[1.5em] w-[1.5em] items-center justify-center rounded-full border border-gold/70 align-middle text-[0.46em] font-black leading-none tabular-nums text-gold-strong">
                {digits.format(part.n)}
              </span>
            </span>
          </span>
        ) : (
          <span key={`w-${i}`}>{" "}{part.text}</span>
        )
      )}
      {tailAyah !== null && (
        <span>
          <span className="whitespace-nowrap">
            {"\u00A0"}
            <span className="mx-[0.12em] inline-flex h-[1.5em] w-[1.5em] items-center justify-center rounded-full border border-gold/70 align-middle text-[0.46em] font-black leading-none tabular-nums text-gold-strong">
              {digits.format(tailAyah)}
            </span>
          </span>
        </span>
      )}
      {quoted && <span aria-hidden>{" \u2026\u00BB"}</span>}
    </p>
  );
}
