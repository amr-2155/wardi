import type { QuranDataset } from "@/lib/quran/types";
import { selectTafsir } from "./core";
import { REVIEWED_TAFSIR } from "./sources";
import type { RichTafsirEntry, TafsirResult } from "./types";

export { TAFSIR_SYSTEM_PROMPT, TAFSIR_SYSTEM_PROMPT_VERSION } from "./systemPrompt";
export {
  resolveTafsirContext,
  selectTafsir,
  validateGeneratedTafsir,
  validateRichTafsirEntry,
} from "./core";
export {
  getCuratedTafsir,
  getReviewedTafsir,
  RICH_TAFSIR,
  REVIEWED_TAFSIR,
  RICH_TAFSIR_META,
} from "./sources";
export type {
  RichTafsirEntry,
  TafsirBenefit,
  TafsirContext,
  TafsirProvider,
  TafsirResult,
  TafsirReviewStatus,
  TafsirUnavailableReason,
} from "./types";

/**
 * Synchronous model for rendering: reviewed entry first, then a published
 * source, or an honest unavailable state. Never calls the network.
 */
export function buildTafsirModel(
  ref: string,
  dataset: QuranDataset | null,
  published: RichTafsirEntry[] = []
): TafsirResult {
  return selectTafsir({
    ref,
    dataset,
    curated: REVIEWED_TAFSIR,
    published,
    aiEnabled: false,
  });
}
