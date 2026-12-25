import fs from 'node:fs';
import { analyzePage, loadAlpha, PAGE_W, PAGE_H } from './scripts/lib/mushaf-lines.mjs';
const d = JSON.parse(fs.readFileSync('public/quran/ayah-map.json', 'utf8'));
const list = d.pages['10'];
const a = await loadAlpha('public/quran/pages', 10);
const lines = analyzePage(a);
for (const e of list.filter((x) => x.s === 2 && x.a >= 64 && x.a <= 68)) {
  console.log(
    `${e.s}:${e.a}`,
    'hl',
    JSON.stringify((e.hl || []).map((h) => [Math.round(h[0] * PAGE_W), Math.round(h[2] * PAGE_W), Math.round(h[1] * PAGE_H), Math.round(h[3] * PAGE_H)])),
    'r',
    JSON.stringify(e.r.map((r) => [Math.round(r[0] * PAGE_W), Math.round(r[1] * PAGE_H), Math.round(r[2] * PAGE_W), Math.round(r[3] * PAGE_H)])),
  );
}
for (const l of lines) {
  if (l.band[0] > 550 && l.band[0] < 800) {
    console.log('band', JSON.stringify(l.band), 'meds', JSON.stringify(l.meds.map((m) => [m.x0, m.x1, m.y0, m.y1])), 'segs', JSON.stringify(l.segs.map((s) => [s.x0, s.x1])));
  }
}
