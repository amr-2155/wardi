import fs from 'node:fs';
import { analyzePage, loadAlpha, PAGE_W, PAGE_H } from './scripts/lib/mushaf-lines.mjs';

const d = JSON.parse(fs.readFileSync('public/quran/ayah-map.json', 'utf8'));
const page = Number(process.argv[2] || 2);
const list = d.pages[String(page)];
const a = await loadAlpha('public/quran/pages', page);
const lines = analyzePage(a);

function columnInk(band) {
  const cols = new Int32Array(PAGE_W);
  for (let y = band[0]; y < band[1]; y += 1) {
    const row = y * PAGE_W;
    for (let x = 40; x < PAGE_W - 40; x += 1) if (a[row + x] > 40) cols[x] += 1;
  }
  const pre = new Int32Array(PAGE_W + 1);
  for (let x = 0; x < PAGE_W; x += 1) pre[x + 1] = pre[x] + cols[x];
  return pre;
}
const inkIn = (pre, x0, x1) => {
  const a0 = Math.max(0, Math.min(PAGE_W - 1, Math.round(x0)));
  const a1 = Math.max(0, Math.min(PAGE_W - 1, Math.round(x1)));
  return a1 < a0 ? 0 : pre[a1 + 1] - pre[a0];
};

const segs = [];
lines.forEach((line, li) => {
  for (const seg of [...line.segs].sort((p, q) => q.x1 - p.x1)) segs.push({ seg, line, li });
});
const want = [];
list.forEach((entry, index) => {
  for (const box of [...entry.r].sort((p, q) => p[1] - q[1] || q[2] - p[2])) want.push({ index, box, ref: `${entry.s}:${entry.a}` });
});
const pre = lines.map((l) => columnInk(l.band));
const kept = segs.filter((sg) => {
  const bandH = sg.line.band[1] - sg.line.band[0];
  return want.some((w) => {
    const ov = Math.min(w.box[3] * PAGE_H, sg.line.band[1]) - Math.max(w.box[1] * PAGE_H, sg.line.band[0]);
    if (ov < bandH * 0.4) return false;
    return inkIn(pre[sg.li], Math.max(sg.seg.x0, w.box[0] * PAGE_W), Math.min(sg.seg.x1, w.box[2] * PAGE_W)) > 0;
  });
});
console.log('page', page, 'segments', segs.length, 'kept', kept.length, 'wants', want.length);
for (const sg of segs) {
  const bandH = sg.line.band[1] - sg.line.band[0];
  const hits = want.filter((w) => {
    const ov = Math.min(w.box[3] * PAGE_H, sg.line.band[1]) - Math.max(w.box[1] * PAGE_H, sg.line.band[0]);
    return ov >= bandH * 0.4 && inkIn(pre[sg.li], Math.max(sg.seg.x0, w.box[0] * PAGE_W), Math.min(sg.seg.x1, w.box[2] * PAGE_W)) > 0;
  }).map((w) => w.ref);
  console.log(' band', JSON.stringify(sg.line.band), 'seg', sg.seg.x0, sg.seg.x1, 'hits', hits.join(',') || '-');
}
console.log('wants', want.map((w) => `${w.ref}[${Math.round(w.box[1] * PAGE_H)}-${Math.round(w.box[3] * PAGE_H)}]`).join(' '));
