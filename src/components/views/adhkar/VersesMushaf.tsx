"use client";

import { useMemo } from "react";
import type { CSSProperties } from "react";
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

/* The printed mushaf closes every ayah with a small gold rosette: a scalloped
   outer ring, a thin inner circle, and the ayah number in the middle. A plain
   bordered circle reads as a badge, so the ornament is drawn here instead. */
function rosettePath(petals = 12, outer = 11.2, inner = 8.6, cx = 12, cy = 12): string {
  const step = (Math.PI * 2) / petals;
  let d = "";
  for (let i = 0; i < petals; i += 1) {
    const a0 = i * step;
    const a1 = a0 + step / 2;
    const a2 = a0 + step;
    const x0 = cx + inner * Math.cos(a0);
    const y0 = cy + inner * Math.sin(a0);
    const xc = cx + outer * Math.cos(a1);
    const yc = cy + outer * Math.sin(a1);
    const x1 = cx + inner * Math.cos(a2);
    const y1 = cy + inner * Math.sin(a2);
    d += i === 0 ? `M${x0.toFixed(2)} ${y0.toFixed(2)}` : "";
    d += `Q${xc.toFixed(2)} ${yc.toFixed(2)} ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  }
  return `${d}Z`;
}

const ROSETTE = rosettePath();

/** The ayah number inside the mushaf rosette. */
function AyahMedallion({ n, label }: { n: number; label: string }) {
  const size = label.length >= 3 ? 5.8 : 7.9;
  return (
    <svg
      viewBox="0 0 24 24"
      style={{ height: "var(--ayah-mark, 1.62em)", width: "var(--ayah-mark, 1.62em)" }}
      className="mx-[0.1em] inline-block shrink-0 align-middle text-gold-strong"
      aria-label={label}
      role="img"
    >
      <path d={ROSETTE} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <circle cx="12" cy="12" r="6.1" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.95" />
      <text
        x="12"
        y="12.4"
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize={size}
        fontWeight="900"
        fill="currentColor"
      >
        {label}
      </text>
    </svg>
  );
}

export function VersesMushaf({
  text,
  source,
  size = "md",
  excerpt = false,
  noAyahMark = false,
}: {
  text: string;
  /** The card's source line, e.g. "The Noble Quran — al-Baqarah (2:255)". */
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
      /* FROZEN with the type it sits in (Amr, 28 Dec 2026): the rosette is
         sized in em so it follows the words, and 1.92em on the recite screen is
         the size he settled on. Do not retune it in a later visual pass. */
      style={{ "--ayah-mark": size === "sm" ? "1.62em" : "1.92em" } as CSSProperties}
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
              <AyahMedallion n={part.n} label={digits.format(part.n)} />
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
            <AyahMedallion n={tailAyah} label={digits.format(tailAyah)} />
          </span>
        </span>
      )}
      {quoted && <span aria-hidden>{" \u2026\u00BB"}</span>}
    </p>
  );
}
