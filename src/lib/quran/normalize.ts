const DIACRITICS_RE = /[\u064B-\u065F\u0670\u0640]/g;
const ALIF_VARIANTS = /[أإآٱ]/g;
const HAMZA_VARIANTS = /[ؤئ]/g;

export function normalizeArabic(text: string): string {
  return text
    .replace(DIACRITICS_RE, "")
    .replace(ALIF_VARIANTS, "ا")
    .replace(HAMZA_VARIANTS, "ء")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[^\u0621-\u064A\s0-9]/g, "")
    .trim()
    .replace(/\s+/g, " ");
}

export function makeNormalizedIndex(text: string): string {
  return normalizeArabic(text);
}

export function normalizeForCompare(a: string): string {
  return normalizeArabic(a);
}

/**
 * A second, looser form used only by search.
 *
 * The Uthmani text writes the "a" of ٱلرَّحْمَٰن as a superscript alef, which the
 * normal form drops, so a reader who types الرحمان with a full alef found
 * nothing. Dropping every alef from both sides makes الرحمن and الرحمان land on
 * the same verse. It is applied only to queries long enough to stay meaningful
 * once their alefs are gone.
 */
export function makeLooseIndex(text: string): string {
  return normalizeArabic(text).replace(/ا/g, "").replace(/\s+/g, " ").trim();
}
