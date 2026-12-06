#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""播放页封面 + 播放列表上层回归（module_music_contract.md §6.35）

复现两个用户截图：
1. 播放页左侧 402×402 封面全黑；
2. 点顶部「播放列表」后卡片层没有背景、主页内容透出，像界面丢了。
"""
import os
import sys
import time

os.environ.setdefault("CDP_PORT", "9333")
from e2e_cdp import CDP  # noqa: E402

BASE = os.environ.get("APP_BASE", "http://127.0.0.1:8787")
C = None


def mouse(c, x, y):
    c.cmd("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": x, "y": y})
    c.cmd("Input.dispatchMouseEvent", {"type": "mousePressed", "x": x, "y": y,
                                       "button": "left", "clickCount": 1})
    c.cmd("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": x, "y": y,
                                       "button": "left", "clickCount": 1})


def wait(c, expr, timeout=8.0):
    end = time.time() + timeout
    while time.time() < end:
        if c.ev(expr):
            return True
        time.sleep(0.2)
    return False


def main():
    global C
    c = CDP()
    C = c
    c.cmd("Page.bringToFront")
    c.cmd("Emulation.setDeviceMetricsOverride", {
        "width": 1920, "height": 1080, "deviceScaleFactor": 1, "mobile": False,
    })
    c.cmd("Page.navigate", {"url": BASE + "/index.html"})
    assert wait(c, "document.querySelectorAll('#inner .card,#inner .trow').length > 5")
    c.mute_audio()
    print("stage home")

    c.ev("document.querySelector('.tab.search').click()")
    time.sleep(0.6)
    c.ev("document.getElementById('q').value='李荣浩'; document.getElementById('qgo').click()")
    assert wait(c, "document.querySelectorAll('#inner .trow').length >= 3", 20)
    time.sleep(1.2)
    print("stage search")

    box = c.ev("(()=>{const e=document.querySelectorAll('#inner .trow')[2];"
               "const r=e.getBoundingClientRect();"
               "return {x:r.x+r.width/2,y:r.y+r.height/2}})()")
    mouse(c, box["x"], box["y"])

    assert wait(c, "document.getElementById('player').classList.contains('on')")
    print("stage player")
    assert wait(c, "(()=>{const i=document.querySelector('#p-art img');return i&&i.naturalWidth>0})()", 8), \
        "player cover still blank"
    player = c.ev("({name:document.getElementById('p-name').textContent,"
                  "art:document.querySelector('#p-art img').naturalWidth})")
    assert player["name"] == "老街", player
    print("PASS player cover %s %dpx" % (player["name"], player["art"]))
    c.shot("music-player-cover-fixed")

    c.ev("document.getElementById('backBtn').click()")
    assert wait(c, "!document.getElementById('player').classList.contains('on')")
    c.ev("document.getElementById('tab-plist').click()")
    assert wait(c, "document.getElementById('pl').classList.contains('on')")
    assert wait(c, "document.querySelectorAll('#pl-row .pl-card').length >= 3")
    assert wait(c, "getComputedStyle(document.getElementById('pl-bg')).backgroundImage !== 'none'", 10)
    assert wait(c, "(()=>{const i=document.querySelector('#pl-row .pl-card img');return i&&i.naturalWidth>0})()", 10)

    state = c.ev("""(()=>{const pl=document.getElementById('pl'),bg=document.getElementById('pl-bg'),
      card=document.querySelector('#pl-row .pl-card img');
      return {cls:pl.className,bg:getComputedStyle(bg).backgroundImage,
        solid:getComputedStyle(pl).backgroundColor,
        cards:document.querySelectorAll('#pl-row .pl-card').length,
        cardW:card&&card.naturalWidth,
        title:document.getElementById('pl-cap').textContent}})()""")
    assert "on level1" in state["cls"], state
    assert "/img?" in state["bg"], state
    assert state["solid"] not in ("rgba(0, 0, 0, 0)", "transparent"), state
    assert state["cards"] >= 3, state
    assert state["cardW"] and state["cardW"] > 0, state
    print("PASS playlist %s · %d cards · bg loaded" % (state["title"], state["cards"]))
    c.shot("music-plist-fixed")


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
