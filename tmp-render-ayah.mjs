import fs from 'node:fs';
import sharp from 'sharp';
import { PAGE_W, PAGE_H } from './scripts/lib/mushaf-lines.mjs';

const d = JSON.parse(fs.readFileSync('public/quran/ayah-map.json', 'utf8'));
const [pageArg, sArg, aArg] = process.argv.slice(2);
const page = Number(pageArg || 10);
const s = Number(sArg || 2);
const a = Number(aArg || 64);
const list = d.pages[String(page)];
const e = list.find((x) => x.s === s && x.a === a);

const SCREEN = 412;
const INSET = 14;
const imgW = Math.floor(SCREEN - 2 * INSET);
const imgH = Math.floor(imgW / (PAGE_W / PAGE_H));
const DPR = 2;
const outW = imgW * DPR;
const pageBuf = await sharp(`public/quran/pages/${page}.webp`)
  .flatten({ background: '#fff' })
  .resize({ width: outW, height: imgH * DPR, fit: 'fill' })
  .png()
  .toBuffer();

let svg = '';
for (const r of e.hl) {
  const x = r[0] * imgW * DPR;
  const y = r[1] * imgH * DPR;
  const w = (r[2] - r[0]) * imgW * DPR;
  const h = (r[3] - r[1]) * imgH * DPR;
  svg += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${4 * DPR}" fill="#d9b878" fill-opacity="0.20"/>`;
}
const out = `/tmp/page${page}-${s}-${a}.png`;
await sharp(pageBuf)
  .composite([{ input: Buffer.from(`<svg width="${outW}" height="${imgH * DPR}">${svg}</svg>`) }])
  .png()
  .toFile(out);
console.log(out, `${outW}x${imgH * DPR}`, 'rects', e.hl.length);
