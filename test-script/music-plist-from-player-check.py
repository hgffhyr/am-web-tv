#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""播放页点「播放列表」必须整页盖住播放器（module_music_contract.md §6.38）

复现：播放页打开后点顶部「播放列表」，#pl 仍压在 #player(z30) 后面，
看到的是播放页歌词/封面透出来，列表没有整屏。
预期：#pl.on 的 z-index 高于 #player，背景 #0c0c0e 不透明，命中测试落在 #pl 内。
"""
import json
import os
import sys
import time
import urllib.request

os.environ.setdefault("CDP_PORT", "9333")
import e2e_cdp  # noqa: E402
from e2e_cdp import CDP  # noqa: E402

BASE = os.environ.get("APP_BASE", "http://127.0.0.1:8787")
C = None


def _target():
    pages = [t for t in json.load(urllib.request.urlopen(
        "http://127.0.0.1:%s/json/list" % os.environ["CDP_PORT"])) if t.get("type") == "page"]
    for t in pages:
        if "/index.html" in (t.get("url") or ""):
            return t
    return pages[0]


def click(c, x, y):
    for typ in ("mouseMoved", "mousePressed", "mouseReleased"):
        p = {"type": typ, "x": x, "y": y}
        if typ != "mouseMoved":
            p.update({"button": "left", "clickCount": 1})
        c.cmd("Input.dispatchMouseEvent", p)
    time.sleep(0.4)


def main():
    global C
    e2e_cdp.target = _target
    c = CDP()
    C = c
    c.cmd("Emulation.setDeviceMetricsOverride", {
        "width": 1920, "height": 1080, "deviceScaleFactor": 1, "mobile": False,
    })
    c.cmd("Page.navigate", {"url": BASE + "/index.html"})
    for _ in range(40):
        time.sleep(0.3)
        if c.ev("document.querySelectorAll('#inner .card,#inner .trow').length > 5"):
            break
    c.mute_audio()

    c.ev("document.querySelector('.tab.search').click()")
    time.sleep(0.5)
    c.ev("document.getElementById('q').value='李荣浩';document.getElementById('qgo').click()")
    for _ in range(40):
        time.sleep(0.5)
        if c.ev("document.querySelectorAll('#inner .trow').length >= 4"):
            break
    box = c.ev("""(()=>{const e=[...document.querySelectorAll('#inner .trow')]
      .find(x=>x.querySelector('.meta .t').textContent==='不将就');
      const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()""")
    click(c, box["x"], box["y"])
    for _ in range(20):
        time.sleep(0.2)
        if c.ev("document.getElementById('player').classList.contains('on')"):
            break
    assert c.ev("document.getElementById('player').classList.contains('on')"), "播放页未打开"

    c.ev("document.getElementById('tab-plist').click()")
    time.sleep(1.0)
    got = c.ev("""(()=>{const p=document.getElementById('pl'),cs=getComputedStyle(p);
      const e=document.elementFromPoint(960,540);
      return {on:p.classList.contains('on'),level:p.classList.contains('level1'),
        z:+cs.zIndex,bg:cs.backgroundColor,opacity:cs.opacity,
        cards:document.querySelectorAll('#pl-row .pl-card').length,
        hitInPL:!!(e&&e.closest('#pl')),playerOn:document.getElementById('player').classList.contains('on')}})()""")
    assert got["on"] and got["level"], got
    assert got["z"] > 30, "播放列表 z-index 没有盖过播放器: %r" % got
    assert got["bg"] == "rgb(12, 12, 14)" and got["opacity"] == "1", got
    assert got["cards"] == 30 and got["hitInPL"] and got["playerOn"], got
    print("PASS 播放页打开播放列表：整页盖住播放器，30 张卡片，命中 #pl")
    c.shot("music-plist-from-player-fixed")


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print("FAIL", e)
        sys.exit(1)
    finally:
        if C:
            try:
                C.stop_audio()
            except Exception:
                pass
