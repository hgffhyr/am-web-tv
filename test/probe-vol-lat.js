/* 量一下音量接口的延迟：常驻 daemon 裸测 + 走 /json/volume 的 HTTP 往返
   用法：node test/probe-vol-lat.js            （只测 daemon）
        node test/probe-vol-lat.js http://127.0.0.1:8787   （再测 HTTP） */
const { spawn } = require("child_process");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const sleep = ms => new Promise(r => setTimeout(r, ms));

function daemon() {
  const p = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(ROOT, "tools", "volume-daemon.ps1")], { windowsHide: true });
  p.stdout.setEncoding("utf8");
  let buf = "";
  const waiters = new Map();
  let seq = 0, ready = false;
  p.stdout.on("data", c => {
    buf += c;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (line.includes('"ready"')) { ready = true; continue; }
      const k = line.indexOf("|"); if (k < 0) continue;
      const w = waiters.get(line.slice(0, k));
      if (w) { waiters.delete(line.slice(0, k)); w(line.slice(k + 1)); }
    }
  });
  const call = cmd => new Promise(res => {
    const id = String(++seq);
    waiters.set(id, res);
    p.stdin.write(id + " " + cmd + "\n");
  });
  return { p, call, isReady: () => ready };
}

(async () => {
  const t0 = Date.now();
  const d = daemon();
  while (!d.isReady() && Date.now() - t0 < 15000) await sleep(50);
  console.log(`daemon 就绪 ${Date.now() - t0}ms`);
  const start = await d.call("get");
  console.log("初始:", start.trim());

  const lv0 = parseInt((start.match(/"level":(\d+)/) || [])[1], 10);
  const times = [];
  for (let i = 1; i <= 10; i++) {
    const v = 10 + i * 3;
    const t = process.hrtime.bigint();
    await d.call("set " + v);
    times.push(Number(process.hrtime.bigint() - t) / 1e6);
  }
  console.log("daemon set 10 次(ms):", times.map(x => x.toFixed(1)).join(" "));
  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  console.log(`daemon 平均 ${avg.toFixed(1)}ms  最慢 ${Math.max(...times).toFixed(1)}ms`);

  const base = process.argv[2];
  if (base) {
    const http = [];
    for (let i = 1; i <= 10; i++) {
      const t = Date.now();
      const r = await fetch(base + "/json/volume?level=" + (10 + i * 3)).then(r => r.json());
      http.push(Date.now() - t);
      if (!r.ok) console.log("HTTP 失败", r);
    }
    console.log("HTTP set 10 次(ms):", http.map(x => x.toFixed(0)).join(" "));
  }

  if (lv0 >= 0) { await d.call("set " + lv0); console.log("已复位到 " + lv0 + "%"); }
  d.p.stdin.write("quit\n");
  await sleep(400);
  d.p.kill();
})();
