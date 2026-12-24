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
| current | **47** | all **missing** (no band at all) |

No wrong band remains anywhere: zero ornament, coverage, start-late, end-early,
off-line and shared findings.

The 47 missing ayahs are on 32 pages; their tap boxes sit on a neighbouring
ayah's printed words, so the builder refuses to draw a band over text that is
not theirs and leaves the ayah unmarked rather than wrong:

    19:88@311 21:14@323 21:20@323 21:106@331 22:32@336 23:1@342 23:22@343
    23:25@343 23:111@349 26:220@376 32:1@415 34:25@431 34:30@431 35:23@437
    36:78@445 37:2@446 37:13@446 37:164@452 38:1@453 44:52@498 52:42@525
    53:25@526 55:46@533 55:62@533 56:22@535 68:16@564 74:41@576 78:13@582
    79:30@584 79:31@584 79:35@584 79:37@584 81:20@586 81:21@586 83:25@588
    84:24@589 85:12@590 87:14@592 88:11@592 88:13@592 88:16@592 89:10@593
    89:11@593 89:13@593 89:14@593 91:9@595 107:3@602

## Next step

Correct those ayahs' tap boxes in `public/quran/ayah-map.json` (page by page:
the box must sit on the ayah's own printed words), then

    node scripts/build-ayah-highlight.mjs
    node scripts/verify-ayah-highlight.mjs

until it reports 0 failing. Only then build 1.0.16 (versionCode 17).
