/* 回归测试用的极简 CDP 驱动：起一个无头 Edge，发真实键盘事件、读布局、截图。
   不依赖 puppeteer / npm 包，只用 Node 18+ 内置 fetch 与 WebSocket。
   用法见 test/regression.js */
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const EDGE_CANDIDATES = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"
];
const PORT = Number(process.env.CDP_PORT || 9333);

const VK = {
  ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40,
  Enter: 13, Escape: 27, " ": 32, Backspace: 8, Home: 36, Tab: 9
};
const CODE = { " ": "Space" };

function edgePath() {
  for (const p of EDGE_CANDIDATES) if (fs.existsSync(p)) return p;
  throw new Error("找不到 Edge，测试需要本机装 Microsoft Edge");
}

/* 起浏览器；调用方负责在结束时 proc.kill() */
function launch(url, opts = {}) {
  const ud = path.join(os.tmpdir(), "am-tv-cdp-" + Math.random().toString(16).slice(2, 8));
  const w = opts.width || 1280, h = opts.height || 720;
  const args = [
    "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
    "--hide-scrollbars", "--mute-audio", "--autoplay-policy=no-user-gesture-required",
    `--remote-debugging-port=${PORT}`, `--user-data-dir=${ud}`,
    `--window-size=${w},${h}`, "--force-device-scale-factor=1",
    url
  ];
  const proc = spawn(edgePath(), args, { stdio: "ignore", detached: false });
  return { proc, ud };
}

async function waitJson(ms = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await r.json();
      const page = list.find(t => t.type === "page" && /^https?:/.test(t.url));
      if (page && page.webSocketDebuggerUrl) return page;
    } catch (e) {}
    await sleep(250);
  }
  throw new Error("连不上无头浏览器的调试端口 " + PORT);
}

class Client {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    ws.addEventListener("message", ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) { this.pending.delete(id); reject(new Error("超时: " + method)); }
      }, 20000);
    });
  }
}

async function connect() {
  const page = await waitJson();
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  const c = new Client(ws);
  await c.send("Page.enable");
  await c.send("Runtime.enable");
  return c;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function evalJS(c, expression) {
  const r = await c.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) {
    const d = r.exceptionDetails;
    throw new Error("页面抛错: " + ((d.exception && d.exception.description) || d.text));
  }
  return r.result.value;
}

/* 真键盘：走浏览器输入管线，不是 JS 里 dispatchEvent */
async function key(c, k) {
  const vk = VK[k] != null ? VK[k] : k.toUpperCase().charCodeAt(0);
  const code = CODE[k] || (k.length === 1 ? "Key" + k.toUpperCase() : k);
  await c.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
}

async function shot(c, file) {
  const r = await c.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(file, Buffer.from(r.data, "base64"));
  return file;
}

/* 轮询直到表达式为真，超时返回 false */
async function waitFor(c, expr, ms = 8000, step = 120) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if (await evalJS(c, expr)) return true; } catch (e) {}
    await sleep(step);
  }
  return false;
}

module.exports = { launch, connect, key, evalJS, shot, sleep, waitFor, PORT };
