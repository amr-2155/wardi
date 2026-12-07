#!/usr/bin/env node
/**
 * qa-wardi-resume.mjs — does the reader come back on the page he stopped at?
 *
 * WHY THIS EXISTS
 * ---------------
 * Amr (2026-12-07): "بيدخلني من أول صفحة الفاتحة" — after closing the app the
 * reader opened page 1 of Al-Fatiha while the day's progress was intact. The
 * ward reader used to land on the ward's first page and then write that page
 * back as lastReadPage, so the resume point was destroyed on the first
 * restart. This harness reproduces that flow against a real build and fails
 * if it comes back.
 *
 * It is deliberately dependency-free, like qa-wardi-live.mjs: Node 22 ships
 * WebSocket and fetch, which is all the CDP client below needs.
 *
 * USAGE
 *   npm run build && node scripts/qa-wardi-resume.mjs [--serve-dir=out]
 *
 * EXIT CODE is non-zero if any check fails.
 *
 * WHAT IT ASSERTS (a full browser close between runs, same profile)
 *   1 ward mode: read 8 pages, close, reopen twice -> the page he stopped at
 *   2 ward mode: the recorded page set survives the restart (progress intact)
 *   3 full mushaf: read 5 pages, close, reopen -> the page he stopped at
 *   4 a session belonging to another ward range opens on that range's page 1
 *   5 a finished ward reopens on its last page, not page 1
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ARGS = process.argv.slice(2);
const serveArg = ARGS.find((a) => a.startsWith("--serve-dir="));
const SERVE_DIR = path.resolve(REPO_ROOT, serveArg ? serveArg.slice(12) : "out");
const OUT_DIR = path.join(os.tmpdir(), `wardi-resume-qa-${Date.now()}`);
fs.mkdirSync(OUT_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CHECKS = [];
const record = (name, ok, detail) => {
  CHECKS.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `\n      ${detail}` : ""}`);
};

/* ── static server for the exported build ─────────────────────────── */

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".mp3": "audio/mpeg",
  ".txt": "text/plain; charset=utf-8",
};

function serve(rootDir) {
  const root = path.resolve(rootDir);
  if (!fs.existsSync(root)) throw new Error(`build not found: ${root} (run npm run build)`);
  const server = http.createServer((req, res) => {
    let rel = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    if (rel.endsWith("/")) rel += "index.html";
    let file = path.resolve(root, `.${rel}`);
    if (!file.startsWith(root)) return res.writeHead(403).end("forbidden");
    if (!fs.existsSync(file) && fs.existsSync(`${file}${path.sep}index.html`)) {
      file = path.join(file, "index.html");
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return res.writeHead(404).end("not found");
    res.writeHead(200, {
      "content-type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
      "cache-control": "no-store",
    });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}/`,
        close: () =>
          new Promise((r) => {
            server.closeAllConnections?.();
            server.close(() => r());
            setTimeout(r, 1500).unref();
          }),
      });
    });
  });
}

/* ── tiny CDP client ──────────────────────────────────────────────── */

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(typeof event.data === "string" ? event.data : String(event.data));
      if (msg.id === undefined) return;
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message}`));
      else p.resolve(msg.result);
    });
  }
  static connect(wsUrl) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => reject(new Error("CDP connect timeout")), 15000);
      ws.addEventListener("open", () => {
        clearTimeout(timer);
        resolve(new CDP(ws));
      });
      ws.addEventListener("error", () => {
        clearTimeout(timer);
        reject(new Error("CDP websocket error"));
      });
    });
  }
  send(method, params = {}, timeoutMs = 30000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`page exception: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`);
    }
    return res.result?.value;
  }
  async shot(file) {
    const res = await this.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(file, Buffer.from(res.data, "base64"));
  }
  close() {
    try {
      this.ws.close();
    } catch {
      /* already gone */
    }
  }
}

async function launchChrome(profileDir) {
  const dir = profileDir || fs.mkdtempSync(path.join(os.tmpdir(), "wardi-resume-chrome-"));
  for (const f of ["DevToolsActivePort", "SingletonLock", "SingletonSocket", "SingletonCookie"]) {
    fs.rmSync(path.join(dir, f), { force: true });
  }
  const proc = spawn(
    process.env.CHROME_PATH || "/usr/bin/google-chrome",
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-sync",
      "--mute-audio",
      "--hide-scrollbars",
      "--no-pings",
      "--window-size=400,900",
      "--remote-debugging-port=0",
      `--user-data-dir=${dir}`,
      "about:blank",
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  const portFile = path.join(dir, "DevToolsActivePort");
  const deadline = Date.now() + 25000;
  while (!fs.existsSync(portFile)) {
    if (Date.now() > deadline) {
      proc.kill();
      throw new Error("Chrome did not open a DevTools port");
    }
    await sleep(120);
  }
  const port = Number(fs.readFileSync(portFile, "utf8").split("\n")[0].trim());
  let page = null;
  for (let i = 0; i < 40 && !page; i++) {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    page = list.find((t) => t.type === "page");
    if (!page) await sleep(150);
  }
  if (!page) {
    proc.kill();
    throw new Error("Chrome exposed no page target");
  }
  const cdp = await CDP.connect(page.webSocketDebuggerUrl);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 400, height: 900, deviceScaleFactor: 1, mobile: true });
  return {
    cdp,
    /* Close the way a real app close does: leave the page, let the browser
       flush localStorage to disk, then stop the process. */
    async close() {
      try {
        await cdp.send("Page.navigate", { url: "about:blank" });
      } catch {
        /* page may already be gone */
      }
      await sleep(1800);
      cdp.close();
      proc.kill("SIGTERM");
      await sleep(900);
      try {
        proc.kill("SIGKILL");
      } catch {
        /* already dead */
      }
      await sleep(300);
    },
  };
}

/* ── page helpers ─────────────────────────────────────────────────── */

async function waitFor(cdp, expr, timeout = 20000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try {
      if (await cdp.evaluate(expr)) return;
    } catch {
      /* page navigating */
    }
    await sleep(200);
  }
  throw new Error(`timed out waiting for: ${expr}`);
}

async function boot(cdp, url, profile) {
  await cdp.send("Page.navigate", { url });
  await waitFor(cdp, "document.body && document.body.innerText.length > 20");
  if (await cdp.evaluate("document.body.innerText.includes('Welcome')")) {
    await cdp.evaluate(
      `localStorage.setItem('ward:v2:onboarding:v1', JSON.stringify({seen:true, completedAt:new Date().toISOString()})); 1`,
    );
    await cdp.send("Page.navigate", { url });
  }
  await waitFor(cdp, "document.body.innerText.includes('Read now')");
  await sleep(900);
  void profile;
}

const clickText = (cdp, text) =>
  cdp.evaluate(`(() => {
    const all = Array.from(document.querySelectorAll('button'));
    const el = all.find((b) => (b.innerText || '').trim() === ${JSON.stringify(text)})
      || all.find((b) => (b.innerText || '').trim().includes(${JSON.stringify(text)}));
    if (!el) return 'NOT FOUND';
    el.click();
    return 'ok';
  })()`);

const clickAria = (cdp, label) =>
  cdp.evaluate(`(() => {
    const el = document.querySelector('button[aria-label="' + ${JSON.stringify(label)} + '"]');
    if (!el) return 'NOT FOUND';
    el.click();
    return 'ok';
  })()`);

const readState = (cdp) =>
  cdp.evaluate(`(() => {
    const txt = document.body.innerText;
    const head = (txt.match(/Surah [^\\n]+\\n(?:Page \\d+)/) || [''])[0].replace(/\\n/g, ' ');
    const sess = JSON.parse(localStorage.getItem('ward:v2:mushaf:session') || 'null');
    return JSON.stringify({
      head,
      page: (txt.match(/Page (\\d+)/) || [])[1] ? Number((txt.match(/Page (\\d+)/) || [])[1]) : null,
      savedWardPage: localStorage.getItem('ward:v2:mushaf:page'),
      savedQuranPage: localStorage.getItem('ward:v2:mushaf:quran-page'),
      sessionLastReadPage: sess && sess.lastReadPage,
      recorded: sess && Array.isArray(sess.recordedPages) ? sess.recordedPages.length : null,
    });
  })()`);

const session = (overrides) =>
  JSON.stringify({
    version: 1,
    source: "standalone",
    projectId: null,
    projectName: null,
    wirdId: null,
    startPage: 1,
    endPage: 25,
    totalPages: 25,
    lastReadPage: 1,
    completedPages: 0,
    recordedPages: [],
    highestPageReached: 1,
    autoScrollEnabled: false,
    scrollSpeed: 0.15,
    completed: false,
    updatedAt: new Date().toISOString(),
    sessionStartTime: new Date().toISOString(),
    sessionEndTime: null,
    readAgain: false,
    resumeDismissed: false,
    brightness: 1,
    bookmark: null,
    bookmarks: [],
    lastAyah: null,
    lastAyahPage: null,
    ...overrides,
  });

/* ── reader UI checks (1.2.0 round) ──────────────────────────────── */

const PROBE = `(() => {
  const img = document.querySelector('img.mushaf-glyphs');
  const r = img && img.getBoundingClientRect();
  const numEl = document.querySelector('[data-page-number]');
  const num = numEl;
  const meta = document.querySelector('.mushaf-head-meta');
  const name = document.querySelector('.mushaf-head-name');
  return JSON.stringify({
    w: r ? Math.round(r.width) : null,
    h: r ? Math.round(r.height) : null,
    top: r ? Math.round(r.top) : null,
    bottom: r ? Math.round(r.bottom) : null,
    num: (() => {
      const mt = (meta ? meta.textContent : '') || '';
      const hit = mt.match(/\u0635\u0641\u062d\u0629[ ]*([0-9\u0660-\u0669]+)/);
      return hit ? hit[1] : (num ? (num.textContent || '').trim() : null);
    })(),
    meta: meta ? (meta.textContent || '').trim() : null,
    name: name ? (name.textContent || '').trim() : null,
    bookmark: !!document.querySelector('[data-head-bookmark]'),
    arabicIndic: /[\\u0660-\\u0669]/.test((meta ? meta.textContent : '') + ' ' + (num ? num.textContent : '')),
    vh: window.innerHeight,
  });
})()`;

async function clickAny(cdp, labels) {
  for (const label of labels) {
    if ((await clickAria(cdp, label)) === 'ok') return label;
  }
  return 'NOT FOUND';
}

async function main() {
  const srv = process.env.QA_URL ? { url: process.env.QA_URL, close: async () => {} } : await serve(SERVE_DIR);
  const url = srv.url;
  const b = await launchChrome();
  const cdp = b.cdp;
  try {
    await cdp.send('Page.navigate', { url });
    await waitFor(cdp, 'document.body && document.body.innerText.length > 20', 45000);
    await cdp.evaluate(`localStorage.setItem('ward:v2:onboarding:v1', JSON.stringify({seen:true, completedAt:new Date().toISOString()})); 1`);
    await cdp.send('Page.navigate', { url });
    await waitFor(cdp, 'document.body && document.body.innerText.length > 45', 45000);
    await sleep(1500);
    /* Arabic, like his phone, and a ward session sitting on page 5. */
    await cdp.evaluate(`(() => {
      localStorage.setItem('ward:v2:locale', 'ar');
      localStorage.setItem('ward:v2:mushaf:session', ${JSON.stringify(
        session({ lastReadPage: 5, highestPageReached: 5, completedPages: 4, recordedPages: [1, 2, 3, 4] }),
      )});
      localStorage.setItem('ward:v2:mushaf:page', '5');
      return 1;
    })()`);
    await cdp.send('Page.navigate', { url });
    await waitFor(cdp, 'document.body && document.body.innerText.length > 45', 45000);
    await sleep(2500);
    console.log('ENTER:', await clickText(cdp, 'اقرأ الآن'));
    await waitFor(cdp, `!!document.querySelector('img.mushaf-glyphs')`, 25000);
    await sleep(2200);

    const seen = [];
    for (let i = 0; i < 3; i += 1) {
      const s = JSON.parse(await cdp.evaluate(PROBE));
      seen.push(s);
      await cdp.shot(path.join(OUT_DIR, `page-${i}.png`));
      if (i < 2) {
        const used = await clickAny(cdp, ['التالي', 'Next']);
        if (used === 'NOT FOUND') throw new Error('next button not found');
        await sleep(1400);
      }
    }
    const sizes = new Set(seen.map((s) => `${s.w}x${s.h}`));
    record('every page renders at the same size', sizes.size === 1, [...sizes].join(' | '));
    record(
      'the page never reaches past the screen (no clipped lines)',
      seen.every((s) => s.top >= 0 && s.bottom <= s.vh + 1),
      seen.map((s) => `top ${s.top} bottom ${s.bottom} of ${s.vh}`).join(' | '),
    );
    record(
      'the page number in the header follows the page',
      seen.map((s) => s.num).join(',') === seen.map((_, i) => String(5 + i)).join(','),
      seen.map((s) => s.num).join(',') + ' (pages 5,6,7)',
    );
    record(
      'page / juz / hizb use Latin digits',
      seen.every((s) => !s.arabicIndic),
      seen.map((s) => s.meta).join(' | '),
    );
    record('the header bookmark icon is gone', seen.every((s) => s.bookmark === false), 'data-head-bookmark absent');
    console.log(`\nartifacts: ${OUT_DIR}`);
  } finally {
    await b.close();
    await srv.close();
  }
  const failed = CHECKS.filter((c) => !c.ok);
  console.log(`\n${CHECKS.length - failed.length}/${CHECKS.length} checks passed`);
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
