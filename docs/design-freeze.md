# Design freeze — the type and the Quran text

Amr, 28 Dec 2026: «خلي الخط زي ده والقرآن زي ده».

Settled, and not to be touched by any later visual pass, on the adhkar card or
anywhere else:

- The Quran face: Amiri Quran (`src/app/fonts/AmiriQuran.woff2`, wired in
  `src/app/layout.tsx`). Bundled, never fetched at runtime.
- `.text-dhikr` and `.text-dhikr-quran` in `src/app/globals.css`: family, size
  (1.85rem for a recited passage, 2rem for a plain dhikr), leading, spacing.
- The ayah rosette in `VersesMushaf.tsx`: `1.92em` on the recite screen,
  `1.62em` in the list.
- The dhikr text itself in `src/data/adhkar.ts`, and the rule that a check is
  fixed rather than the words: never edit Quran text to make a test pass.

A later request for "a nicer card" gets built around these: spacing, the bar,
the badges, the narration and the source are all fair game; the type and the
verse are not.
