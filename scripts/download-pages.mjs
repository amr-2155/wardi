// Downloads all 604 Madani Mushaf page images into public/quran/pages/ as WebP.
//
// Source: https://github.com/akram-seid/quran-hd-images (604 pages, 1260x2038
// JPG, standard 15-line Madani Mushaf generated with the quran.com image
// generator from King Fahd Complex fonts). The previous source
// (Bsraccc1/daily-quran) was deleted upstream, which made a fresh clone build an
// app with no Mushaf pages at all.
//
// The reader expects 1024x1656 WebP files with transparent margins: the page
// text is black ink on transparent paper so the mushaf theme paints the paper
// and the dark themes can invert the ink. Each downloaded JPG is therefore
// resized to 1024x1656 and its luminance is turned into the alpha channel.
// That conversion needs ImageMagick (`magick` or `convert`) on PATH.
//
// Usage: node scripts/download-pages.mjs [--out DIR]
import { mkdirSync, statSync, readdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const outFlag = process.argv.indexOf("--out");
const OUT = outFlag > 0 ? process.argv[outFlag + 1] : join(ROOT, "public", "quran", "pages");
const BASE = "https://raw.githubusercontent.com/akram-seid/quran-hd-images/main/images/";

const PAGE_W = 1024;
const PAGE_H = 1656;
const TOTAL = 604;
const CONCURRENCY = 8;
const RETRIES = 3;

const IM = (() => {
  for (const bin of ["magick", "convert"]) {
    const probe = spawnSync(bin, ["-version"], { encoding: "utf8" });
    if (probe.status === 0) return bin;
  }
  return null;
})();
if (!IM) {
  console.error("ImageMagick is required (magick or convert on PATH).");
  process.exit(1);
}

const raw = join(tmpdir(), `wardi-pages-${process.pid}`);
mkdirSync(raw, { recursive: true });
mkdirSync(OUT, { recursive: true });

const pad = (n) => String(n).padStart(3, "0");

async function downloadOne(n) {
  const target = join(OUT, `${n}.webp`);
  try {
    if (statSync(target).size > 2048) return 0;
  } catch {
    /* missing */
  }
  const src = join(raw, `${pad(n)}.jpg`);
  const url = `${BASE}${pad(n)}.jpg`;
  for (let attempt = 1; attempt <= RETRIES; attempt += 1) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 10240 || buf[0] !== 0xff || buf[1] !== 0xd8) {
        throw new Error(`bad payload (${buf.length})`);
      }
      const { writeFileSync } = await import("node:fs");
      writeFileSync(src, buf);
      // Luminance -> alpha: black ink becomes opaque, paper becomes transparent,
      // so the mushaf theme (and its dark inversion) paints through the page.
      const conv = spawnSync(IM, [
        src,
        "-resize", `${PAGE_W}x${PAGE_H}!`,
        "-colorspace", "Gray",
        "-negate",
        "-alpha", "Copy",
        "-fill", "black",
        "-colorize", "100",
        "-quality", "70",
        "-define", "webp:alpha-quality=60",
        target,
      ]);
      if (conv.status !== 0) throw new Error(`convert failed: ${conv.stderr}`);
      if (statSync(target).size < 2048) throw new Error("empty output");
      rmSync(src, { force: true });
      return 1;
    } catch (err) {
      if (attempt === RETRIES) {
        console.error(`  FAIL page ${n}: ${err.message}`);
        return -1;
      }
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
  return -1;
}

async function run() {
  console.log(`downloading ${TOTAL} pages -> ${OUT}`);
  const queue = Array.from({ length: TOTAL }, (_, i) => i + 1);
  let cursor = 0;
  let done = 0;
  let failed = 0;
  const workers = Array.from({ length: CONCURRENCY }, async () => {
    while (cursor < queue.length) {
      const n = queue[cursor];
      cursor += 1;
      const r = await downloadOne(n);
      if (r === 1) done += 1;
      if (r === -1) failed += 1;
    }
  });
  await Promise.all(workers);
  rmSync(raw, { recursive: true, force: true });
  const have = readdirSync(OUT).filter((f) => f.endsWith(".webp")).length;
  console.log(`converted ${done}, failed ${failed}, ${have}/${TOTAL} pages present`);
  if (have !== TOTAL) process.exitCode = 1;
}

run();
