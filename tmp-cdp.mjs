// Minimal CDP driver: open the app, click into the mushaf reader, screenshot.
const CDP = "http://127.0.0.1:9222";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function targets() {
  const r = await fetch(`${CDP}/json`);
  return r.json();
}

async function main() {
  let list = [];
  for (let i = 0; i < 40; i += 1) {
    try {
      list = await targets();
      if (list.some((t) => t.type === "page")) break;
    } catch {}
    await sleep(500);
  }
  const page = list.find((t) => t.type === "page");
  if (!page) throw new Error("no page target");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  });
  await new Promise((res) => ws.addEventListener("open", res));
  const send = (method, params = {}) =>
    new Promise((res) => {
      id += 1;
      pending.set(id, res);
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evalJs = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    return r.result?.result?.value;
  };
  const shot = async (path) => {
    const r = await send("Page.captureScreenshot", { format: "png" });
    const fs = await import("node:fs");
    fs.writeFileSync(path, Buffer.from(r.result.data, "base64"));
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await send("Page.navigate", { url: "http://localhost:3000/" });
  await sleep(6000);
  await shot("/tmp/r-home.png");
  console.log("home text:", (await evalJs("document.body.innerText.slice(0,240)") || "").replace(/\n/g, " | "));

  const clicked = await evalJs(`(() => {
    const els = Array.from(document.querySelectorAll('button,a,[role="button"]'));
    const hit = els.find((e) => /مصحف|المصحف/.test(e.textContent || ''));
    if (!hit) return 'no-target';
    hit.click();
    return (hit.textContent || '').trim().slice(0, 40);
  })()`);
  console.log("clicked:", clicked);
  await sleep(5000);
  await shot("/tmp/r-reader.png");
  console.log("reader text:", (await evalJs("document.body.innerText.slice(0,200)") || "").replace(/\n/g, " | "));
  // Element at the top-left corner of the screen
  const info = await evalJs(`(() => {
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.left < 40 && r.top > 90 && r.top < 220) {
        const cs = getComputedStyle(el);
        out.push({ tag: el.tagName, cls: (el.className || '').toString().slice(0, 70), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), bg: cs.backgroundColor, border: cs.borderTopWidth + ' ' + cs.borderTopColor, radius: cs.borderRadius });
      }
    }
    return JSON.stringify(out.slice(0, 12));
  })()`);
  console.log("left-edge elements:", info);
  ws.close();
}

main().catch((e) => {
  console.error("ERR", e.message);
  process.exit(1);
});
