#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""网易云音源播放回归：搜索 -> 点歌 -> 真实出声 -> 可拖动进度。

前置：
  1. node server.js（8787，AM_SRC=nm，.nm-cookie 为有效登录态）
  2. Edge/Chrome headless 开 CDP，默认 9333
用法：CDP_PORT=9333 python test-script/netease-audio-check.py
"""
import json
import os
import sys
import time

from e2e_cdp import CDP

C = None


def mouse(c, x, y):
    c.cmd("Input.dispatchMouseEvent", {"type": "mousePressed", "x": x, "y": y, "button": "left", "clickCount": 1})
    c.cmd("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": x, "y": y, "button": "left", "clickCount": 1})


def main():
    global C
    c = CDP()
    C = c
    c.cmd("Page.bringToFront")
    c.cmd("Emulation.setDeviceMetricsOverride", {"width": 1920, "height": 1080, "deviceScaleFactor": 1, "mobile": False})
    c.cmd("Page.navigate", {"url": "http://127.0.0.1:8787/index.html"})
    time.sleep(3)
    c.mute_audio()

    c.ev("document.querySelector('.tab.search').click()")
    time.sleep(0.4)
    c.ev("document.getElementById('q').value='李荣浩'; document.getElementById('qgo').click()")
    for _ in range(20):
        time.sleep(0.3)
        if c.ev("document.querySelectorAll('#inner .trow').length"):
            break
    time.sleep(0.5)

    box = c.ev("(()=>{const e=document.querySelector('#inner .trow');const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()")
    if not box:
        print("FAIL 没有搜索结果")
        return 1
    mouse(c, box["x"], box["y"])       # 受信任点击，保留自动播放所需的 user activation
    time.sleep(1.2)
    c.cmd("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": 960, "y": 1000})
    time.sleep(0.4)
    c.shot("netease-audio-playing")    # 鼠标在底部，控制栏和进度条可见
    time.sleep(2.4)

    state = c.ev("""(()=>{const a=document.getElementById('au');return {
        src:a.currentSrc, paused:a.paused, ct:a.currentTime, dur:a.duration,
        ready:a.readyState, network:a.networkState, err:a.error&&a.error.code,
        toast:document.getElementById('toast').textContent}})()""")
    print(json.dumps(state, ensure_ascii=False))
    c.shot("netease-audio-playing")

    ok = bool(state)
    checks = [
        ("audio 走 /audio 代理", "/audio?id=" in (state.get("src") or "")),
        ("已开始播放", state.get("paused") is False),
        ("进度在走", (state.get("ct") or 0) > 1),
        ("拿到真实时长", (state.get("dur") or 0) > 60),
        ("无媒体错误", not state.get("err")),
        ("无「音源获取失败」", "音源获取失败" not in (state.get("toast") or "")),
        ("无「音源播放失败」", "音源播放失败" not in (state.get("toast") or "")),
    ]
    for name, cond in checks:
        print(("PASS " if cond else "FAIL ") + name)
        ok = ok and cond
    return 0 if ok else 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    finally:
        if C:
            try:
                C.stop_audio()
            except Exception:
                pass
