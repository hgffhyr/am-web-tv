#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""搜索结果 stack 列表：点第 N 行必须播第 N 首（module_music_contract.md §6.34）

复现 bug：点第 3 行「老街」仍播第 1 行「恋人」。
根因：stack 里每个 .trow 的 data-row 是货架序号，不是 rows 焦点行；
点击时直接把 data-row 当 state.row，paintFocus 又落回第一行。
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


def main():
    global C
    c = CDP()
    C = c
    c.cmd("Page.bringToFront")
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
    c.ev("document.getElementById('q').value='李荣浩'; document.getElementById('qgo').click()")
    for _ in range(40):
        time.sleep(0.5)
        if c.ev("document.querySelectorAll('#inner .trow').length >= 3"):
            break

    names = c.ev("[...document.querySelectorAll('#inner .trow .meta .t')].slice(0,4).map(e=>e.textContent)")
    assert len(names) >= 4, names

    for idx in (0, 1, 2, 3):
        box = c.ev("(()=>{const e=document.querySelectorAll('#inner .trow')[%d];"
                   "const r=e.getBoundingClientRect();"
                   "return {x:r.x+r.width/2,y:r.y+r.height/2}})()" % idx)
        mouse(c, box["x"], box["y"])
        got = None
        for _ in range(60):
            time.sleep(0.25)
            got = c.ev("({on:document.getElementById('player').classList.contains('on'),"
                       "name:document.getElementById('p-name').textContent,"
                       "src:document.getElementById('au').currentSrc,"
                       "paused:document.getElementById('au').paused,"
                       "ct:document.getElementById('au').currentTime,"
                       "ready:document.getElementById('au').readyState,"
                       "auCount:document.querySelectorAll('audio').length})")
            if (got and got["on"] and got["name"] == names[idx] and
                    "/audio?id=" in (got["src"] or "") and not got["paused"] and
                    got["ready"] >= 2 and got["ct"] > 0.5):
                break
        assert got and got["on"], got
        assert got["name"] == names[idx], "click row %d -> %r, want %r" % (idx, got["name"], names[idx])
        assert "/audio?id=" in (got["src"] or ""), got
        assert not got["paused"], got
        assert got["ready"] >= 2 and got["ct"] > 0.5, got
        assert got["auCount"] == 1, "a second audio element is playing: %r" % got
        print("PASS row %d -> %s" % (idx + 1, got["name"]))
        if idx == 2:
            c.shot("music-search-third-row")
        if idx == 3:
            c.shot("music-search-fourth-row")
        c.ev("document.getElementById('backBtn').click()")
        for _ in range(20):
            time.sleep(0.2)
            if not c.ev("document.getElementById('player').classList.contains('on')"):
                break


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
