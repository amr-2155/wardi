# Wardi 1.0.16 — ayah highlight: state and how to continue

## What the highlight is now

- **Style:** preset **b** — the band covers 60% of the printed line's ink height,
  at 20% opacity, 4px corner radius, spanning the ayah's whole width on every
  line it is printed on. One switch: `HIGHLIGHT_STYLE` in
  `src/lib/quran/highlightStyle.ts` (`a` 75%/25%, `b` 60%/20%, `c` 45%/15%).
- **Colour:** the mushaf theme's own accent — `HIGHLIGHT_FILL = "var(--mgold)"`,
  the same variable the listen button uses — so the band changes with the
  palette instead of being a fixed gold.
- **Height:** a share of the printed line measured in screen pixels
  (`bandPx(lineHeightPx)`), centred on the line, so the band keeps the same
  weight at any screen size. On a 412px-wide screen the page is drawn 384x621
  and the bands come out 19 / 17 / 19 px for 2:30's three lines.

## How `hl` is built (`scripts/build-ayah-highlight.mjs`)

`hl` is built from the page raster, not from the tap boxes:

1. `scripts/lib/mushaf-lines.mjs` finds the printed lines, the ayah-number
   medallions (an enclosed white ring that fills the line's height), and the
   text segments between them.
2. On each line the segments and the ayahs whose boxes cover that line are put
   in reading order and paired by a monotone assignment that maximises ink
   overlap. A segment never splits between two ayahs, and an ayah whose box the
   quran-svg geometry cut short still takes the whole of its own text.
3. A second pass gives an ayah that ended up with no segment the best unclaimed
   segment its box covers, including after shifting the box by one or two line
   pitches (some pages' tap geometry sits a line off).

Why this exists: clipping to the tap boxes cut 2:30's third line 126px short of
«تعلمون», because the tap map hands that strip to 2:31.

## Verification (`scripts/verify-ayah-highlight.mjs`)

Every one of the 6,236 ayahs, line by line, against the raster: start and end of
the band against the ayah's own words, no pixel inside an ayah-number medallion,
coverage of the ayah's own ink, exclusivity between ayahs, and presence.

    node scripts/verify-ayah-highlight.mjs            # all pages
    node scripts/verify-ayah-highlight.mjs --verbose
    node scripts/verify-ayah-highlight.mjs --file other.json

Needs `public/quran/pages` (`node scripts/download-pages.mjs`) and `sharp`.

## Where it stands (2026-12-25)

| build | ayahs failing | kinds |
| --- | --- | --- |
| tap-box clipping (before) | 6095 | 8166 ornament, 2565 coverage, 288 start-late, 176 end-early, 175 off-line |
| current | **12** | all **missing** (no band at all) |

No wrong band remains anywhere: zero ornament, coverage, start-late, end-early,
off-line and shared findings.

The 12 missing ayahs are on crowded lines where several ayahs share one printed
run (the ornament between them is not separable on the raster) and every run
around them is already claimed, so the builder leaves them unmarked rather than
drawing a band over words that are not theirs:

    21:13@323 21:106@331 23:26@343 34:25@431 36:78@445 44:52@498 47:5@507
    55:34@532 55:57@533 79:37@584 88:12@592 89:10@593

The verifier counts an ayah's own text on a line as the printed run minus the
stretch a neighbour's band already claims, so two ayahs sharing one run are each
measured on their own slice.

## Next step

Correct those ayahs' tap boxes in `public/quran/ayah-map.json` (page by page:
the box must sit on the ayah's own printed words), then

    node scripts/build-ayah-highlight.mjs
    node scripts/verify-ayah-highlight.mjs

until it reports 0 failing. Only then build 1.0.16 (versionCode 17).
