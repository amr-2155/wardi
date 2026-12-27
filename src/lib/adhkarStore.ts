import { todayKey } from "./dates";

const V2_ADHKAR_COUNTS = "ward:v2:adhkar-counts";
const V2_ADHKAR_FAVORITES = "ward:v2:adhkar-favorites";

/**
 * Upper bound on persisted intentions. A bound is needed because the whole
 * list is parsed and re-serialized on every change; picking the wrong END of
 * the list to drop is what made the previous `slice(-200)` silently discard
 * the intention the user had just added (the view stores newest-first, so the
 * last element is the oldest one).
 */

export type AdhkarCounts = {
  date: string;
  items: Record<string, number>;
};


export function loadAdhkarCounts(): AdhkarCounts {
  try {
    const raw = JSON.parse(localStorage.getItem(V2_ADHKAR_COUNTS) ?? "null") as AdhkarCounts | null;
    if (raw && typeof raw === "object" && typeof raw.date === "string" && raw.items && typeof raw.items === "object") {
      const items: Record<string, number> = {};
      for (const [k, v] of Object.entries(raw.items)) {
        const n = Number(v);
        if (Number.isFinite(n) && n > 0) items[k] = Math.floor(n);
      }
      return { date: raw.date, items };
    }
  } catch {
    /* ignore */
  }
  return { date: todayKey(), items: {} };
}

export function saveAdhkarCounts(state: AdhkarCounts): void {
  try {
    localStorage.setItem(V2_ADHKAR_COUNTS, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}

export function loadSingleDhikrCount(itemId: string, date: string): number {
  const counts = loadAdhkarCounts();
  if (counts.date !== date) return 0;
  return counts.items[itemId] ?? 0;
}

export function bumpDhikrCount(itemId: string, date: string, next: number): void {
  const counts = loadAdhkarCounts();
  const base = counts.date === date ? counts : { date, items: {} };
  saveAdhkarCounts({ date: base.date, items: { ...base.items, [itemId]: Math.max(0, Math.floor(next)) } });
}

export function loadAdhkarFavorites(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(V2_ADHKAR_FAVORITES) ?? "[]");
    return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export function saveAdhkarFavorites(ids: string[]): void {
  try {
    localStorage.setItem(V2_ADHKAR_FAVORITES, JSON.stringify(ids));
  } catch {
    /* ignore */
  }
}

