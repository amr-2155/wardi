# Ayah highlight — independent verification (1.0.18 work)

## What changed
`hl` (the rectangle the app draws) is no longer derived from the tap boxes in
`ayah-map.json`. `scripts/build-ayah-hl-ink.mjs` derives it from the printed
page: ayah-number medallions are found in the raster, the page is walked in
reading order (line by line, right to left), and every printed column is
assigned to an ayah when the walk passes that ayah's medallion. An ayah printed
on four lines gets four bands; a band stops at the medallion, never over it.
`r`/`h`/`t` (tap targets) are untouched.

`scripts/verify-ayah-independent.mjs` checks the result without trusting the
map: same raster medallions, but the page's ayah list comes from
`ayah-meta.json` (Al Quran Cloud pagination), not from `ayah-map.json`. For
every ayah it reports coverage of its own ink, intrusion into a neighbour's,
and medallion overlap.

## Current state
Before: 1316 of 2223 ayahs failed on pages 1-302, 2134 full-line-width bands.
After: 128 of 6236 ayahs still flagged (1-302: 28, 303-569: 63, 570-604: 37).

## What is left
1. Twelve pages print one more medallion than the detector returns:
   176, 251, 272, 293, 309, 379, 454, 461, 480, 528, 589, 600. Each is one
   short, and on each a wide candidate (w 150-220) is dropped: it is either a
   medallion merged with a neighbouring word, or two medallions merged. Decide
   from the crop of that band before accepting either reading; the builder
   keeps the old geometry for these pages rather than guess.
2. A residue of small coverage/intrusion findings on the dense juz-30 pages
   (570-604). Each is a handful of pixels at a band edge next to a medallion.
