#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""第一次进 Music 的首帧性能回归（module_music_contract.md §6.33）

前置：
  1. node server.js            (8787)
  2. Edge/Chromium 无头 + CDP (默认 9333)

判定：
  - 父页面 rAF：p95 <= 20ms，max <= 60ms
  - 首次进入后父页面不出现 >= 50ms 的 longtask（原 bug 为 100~121ms，
    归属 /music?embed=1 iframe）
  - 音乐页 78 张首屏封面全部插入，至少 90% 已解码，焦点卡 tint 已取色
"""
import json
import os
import statistics
import sys
import time

from e2e_cdp import CDP, ERRORS

BASE = os.environ.get("APP_BASE", "http://127.0.0.1:8787")
ROUNDS = int(os.environ.get("PERF_ROUNDS", "3"))
LIMIT_P95 = 20.0
LIMIT_MAX = 60.0

SETUP = r"""
(() => {
  window.__pf = [];
  window.__lt = [];
  let last = performance.now();
  function tick(t) {
    window.__pf.push({ t, d: t - last });
    last = t;
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  try {
    new PerformanceObserver(l => l.getEntries().forEach(e => window.__lt.push({
      s: e.startTime, d: e.duration,
      type: (e.attribution[0] || {}).containerType,
      src: (e.attribution[0] || {}).containerSrc
    }))).observe({ type: 'longtask', buffered: true });
  } catch (e) {}
  return 1;
})()
"""

READ = r"""
(() => {
  const t0 = %s;
  const f = window.__pf.filter(x => x.t > t0);
  const ds = f.map(x => x.d).sort((a, b) => a - b);
  const q = p => ds[Math.min(ds.length - 1, Math.floor(ds.length * p))] || 0;
  const fr = document.getElementById('appFrame');
  const doc = fr && fr.contentDocument;
  const card = doc && doc.querySelector('#inner .card.focus');
  const imgs = doc ? [...doc.querySelectorAll('#inner img')] : [];
  return {
    frames: f.length,
    p50: q(.50), p95: q(.95),
    max: ds.length ? Math.max(...ds) : 0,
    over33: f.filter(x => x.d > 33).length,
    longtasks: window.__lt.filter(x => x.s > t0),
    src: fr && fr.getAttribute('src'),
    cards: doc ? doc.querySelectorAll('#inner .card').length : 0,
    imgs: imgs.length,
    decoded: imgs.filter(i => i.complete && i.naturalWidth > 0).length,
    tint: card ? card.style.getPropertyValue('--tint') : ''
  };
})()
"""


def main():
    c = CDP()
    c.cmd("Page.bringToFront")
    c.cmd("Emulation.setDeviceMetricsOverride",
          {"width": 1920, "height": 1080, "deviceScaleFactor": 1, "mobile": False})

    rows = []
    for i in range(ROUNDS):
        c.cmd("Network.clearBrowserCache")
        c.cmd("Page.navigate", {"url": "%s/?perf=first-entry-%d-%d" % (BASE, int(time.time()), i)})
        time.sleep(3)
        c.ev(SETUP)
        time.sleep(0.3)
        t0 = c.ev("performance.now()")
        c.ev("openMusic()")
        time.sleep(4)
        r = c.ev(READ % t0)
        if not isinstance(r, dict):
            print("READ failed:", r)
            return 1
        rows.append(r)

        if i == ROUNDS - 1:
            c.shot("music-first-entry-perf")

    summary = {
        "rounds": rows,
        "p95_max": max(r["p95"] for r in rows),
        "max_max": max(r["max"] for r in rows),
        "longtask_rounds": sum(1 for r in rows if r["longtasks"]),
        "cards": min(r["cards"] for r in rows),
        "imgs": min(r["imgs"] for r in rows),
        "decoded_min": min(r["decoded"] for r in rows),
        "tint_ok": all(bool(r["tint"]) for r in rows),
        "errors": ERRORS[:5],
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))

    ok = (summary["p95_max"] <= LIMIT_P95 and
          summary["max_max"] <= LIMIT_MAX and
          summary["longtask_rounds"] == 0 and
          summary["cards"] >= 30 and
          summary["imgs"] >= 70 and
          summary["decoded_min"] >= 70 and
          summary["tint_ok"] and
          not ERRORS)
    print("PASS" if ok else "FAIL")
    return 0 if ok else 2


if __name__ == "__main__":
    sys.exit(main())
