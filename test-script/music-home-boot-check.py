#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""音乐主页首屏数据 / 缓存冒烟（独立无头 Edge）

前置：
  AM_PORT=8799 AM_SRC=nm node.exe server.js
  msedge --headless=new --remote-debugging-port=9333 --user-data-dir=%TEMP%\\atv-card-hover about:blank
用法：
  CDP_PORT=9333 APP_BASE=http://127.0.0.1:8799 python test-script/music-home-boot-check.py
断言：
  1. 首屏必须出 5 个货架，#loading 已隐藏；
  2. 第二次 /json/home 走 20s 组合缓存，<250ms；
  3. 页面无未捕获异常，截图到 test-script/shots/music-home-boot.png。
"""
import os
import sys
import threading
import time
import urllib.request

os.environ.setdefault("CDP_PORT", "9333")
os.environ.setdefault("APP_BASE", "http://127.0.0.1:8799")
from e2e_cdp import CDP, ERRORS  # noqa: E402


def heartbeat():
    """独立音乐页没有 home.html 的 1s 心跳；测试进程替它保活，避免服务端 watchdog 收摊。"""
    while True:
        try:
            urllib.request.urlopen(os.environ["APP_BASE"] + "/json/ping", timeout=1).read()
        except Exception:
            pass
        time.sleep(0.8)


def main():
    threading.Thread(target=heartbeat, daemon=True).start()
    c = CDP()
    c.cmd("Page.bringToFront")
    c.goto(os.environ["APP_BASE"] + "/music?embed=1", 1.0)

    state = c.ev("""
      (async function(){
        var t0 = performance.now();
        for (var i = 0; i < 80; i++) {
          var n = document.querySelectorAll('.shelf').length;
          var ld = document.getElementById('loading');
          var hidden = !ld || getComputedStyle(ld).display === 'none';
          if (n > 0 && hidden) {
            return { ms: Math.round(performance.now() - t0), shelves: n,
                     cards: document.querySelectorAll('.card').length,
                     loading: hidden ? 'hidden' : (ld && ld.textContent) };
          }
          await new Promise(function(r){ setTimeout(r, 100); });
        }
        var ld2 = document.getElementById('loading');
        return { ms: -1, shelves: document.querySelectorAll('.shelf').length, cards: 0,
                 loading: ld2 ? ld2.textContent : 'missing' };
      })()
    """)
    print("首屏:", state)
    assert state and state["shelves"] == 5, state
    assert state["cards"] > 0, state

    ms = c.ev("""
      (async function(){
        var t = performance.now();
        var d = await (await fetch('/json/home', {cache:'no-store'})).json();
        return { ms: Math.round(performance.now() - t), shelves: (d.shelves||[]).length };
      })()
    """)
    print("二次请求:", ms)
    assert ms and ms["shelves"] == 5, ms
    assert ms["ms"] < 250, ms

    print("截图:", c.shot("music-home-boot"))
    if ERRORS:
        print("PAGE ERRORS:", ERRORS[:3])
        raise AssertionError("页面存在未捕获异常")
    print("ALL PASS")


if __name__ == "__main__":
    main()
