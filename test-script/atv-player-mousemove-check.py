#!/usr/bin/env python3
"""播放界面鼠标移动唤出底部控制栏（CDP）。

播放公开 720p 测试片源，等控制栏自动隐藏后移动鼠标，断言 #pBottom
不再带 .hide、opacity 回亮，并截图。
"""
import os
import sys
import time

os.environ.setdefault("CDP_PORT", "9333")
from e2e_cdp import CDP  # noqa: E402

STREAM = ("https://devstreaming-cdn.apple.com/videos/streaming/examples/"
          "img_bipbop_adv_example_fmp4/v6/prog_index.m3u8")


def main():
    c = CDP()
    c.cmd("Page.bringToFront")
    c.cmd("Emulation.setDeviceMetricsOverride", {
        "width": 1920, "height": 1080, "deviceScaleFactor": 1, "mobile": False,
    })
    c.cmd("Page.navigate", {"url": "http://127.0.0.1:8787/appletv.html"})
    ready = False
    for _ in range(80):
        time.sleep(0.3)
        try:
            ready = c.ev("!!window.ATV && ATV.items().length > 100")
            if ready:
                break
        except Exception:
            pass
    assert ready, "Apple TV 目录未就绪"

    c.ev("ATV.play({id:'controls-test',title:'控制栏测试',src:'%s'})" % STREAM)
    time.sleep(1.5)
    c.ev("document.getElementById('pv').muted=true; document.getElementById('pv').play()")
    for _ in range(60):
        time.sleep(0.4)
        try:
            if c.ev("document.getElementById('pv').readyState >= 2 && document.getElementById('pv').currentTime > 0.5"):
                break
        except Exception:
            pass
    time.sleep(3.6)
    hidden = c.ev("(()=>{const b=document.getElementById('pBottom');return {hide:b.classList.contains('hide'),op:getComputedStyle(b).opacity}})()")
    assert hidden and hidden["hide"], hidden

    c.cmd("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": 960, "y": 540, "button": "none"})
    time.sleep(0.25)
    shown = c.ev("(()=>{const b=document.getElementById('pBottom');return {hide:b.classList.contains('hide'),op:getComputedStyle(b).opacity,ctl:!!document.getElementById('pCtl')}})()")
    assert shown and not shown["hide"] and float(shown["op"]) > 0.5, shown
    c.shot("atv-player-controls-mousemove")
    print("PASS player controls on mousemove: hidden -> shown", shown)
    print("shot: test-script/shots/atv-player-controls-mousemove.png")


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print("FAIL", e)
        sys.exit(1)
