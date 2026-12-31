"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * App colour palettes (وردي / موف / زيتي, plus the night mode as «ليلي»).
 *
 * The whole app reads its colours from CSS variables, so a palette is one
 * `data-palette` attribute on <html> — no component changes. Own localStorage
 * key (userData.ts is hash-frozen), and the key name is kept from the old
 * accent system so anyone already carrying an accent value still loads.
 */

export type AccentId = "rose" | "mauve" | "olive" | "charcoal";

const KEY = "ward:v2:accent:v1";

export const ACCENTS: readonly AccentId[] = ["rose", "mauve", "olive", "charcoal"];

export function loadAccent(): AccentId {
  try {
    const raw = localStorage.getItem(KEY);
    const id = raw ? (JSON.parse(raw) as unknown) : "rose";
    return ACCENTS.includes(id as AccentId) ? (id as AccentId) : "rose";
  } catch {
    return "rose";
  }
}

export function applyAccentClass(id: AccentId): void {
  document.documentElement.dataset.palette = id;
  /* The old accent attribute tinted the gold family only. Keeping it pinned
     to gold means the palette blocks are the single source of colour. */
  document.documentElement.dataset.accent = "gold";
}

export function useAccent(): [AccentId, (id: AccentId) => void] {
  const [accent, setAccentRaw] = useState<AccentId>("rose");
  /* eslint-disable react-hooks/set-state-in-effect -- hydration-safe load from localStorage */
  useEffect(() => {
    const saved = loadAccent();
    setAccentRaw(saved);
    applyAccentClass(saved);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */
  const setAccent = useCallback((id: AccentId) => {
    setAccentRaw(id);
    applyAccentClass(id);
    try {
      localStorage.setItem(KEY, JSON.stringify(id));
    } catch {
      /* Private-mode storage can throw; the palette simply won't persist. */
    }
  }, []);
  return [accent, setAccent];
}
