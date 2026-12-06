#!/usr/bin/env python3
"""音乐搜索页 -> 播放页：右上角返回胶囊必须恢复（CDP）。"""
import os
import sys
import time

os.environ.setdefault("CDP_PORT", "9333")
from e2e_cdp import CDP  # noqa: E402

C = None


def back_state(c):
    return c.ev("""(()=>{
      const b=document.getElementById('backBtn');
      return {cls:b.className, op:getComputedStyle(b).opacity,
              aria:b.getAttribute('aria-hidden')};
    })()""")


def main():
    global C
    c = CDP()
    C = c
    c.cmd("Page.bringToFront")
    c.cmd("Emulation.setDeviceMetricsOverride", {
        "width": 1920, "height": 1080, "deviceScaleFactor": 1, "mobile": False,
    })
    c.cmd("Page.navigate", {"url": "http://127.0.0.1:8787/index.html"})
    ready = False
    for _ in range(80):
        time.sleep(0.3)
        try:
            ready = c.ev("document.querySelectorAll('#inner .card,#inner .trow').length > 5")
            if ready:
                break
        except Exception:
            pass
    assert ready, "音乐首页未就绪"
    c.mute_audio()

    c.ev("document.querySelector('.tab.search').click()")
    time.sleep(0.4)
    c.ev("document.getElementById('q').value='李荣浩'; document.getElementById('qgo').click()")
    rows = 0
    for _ in range(40):
        time.sleep(0.5)
        try:
            r = c.ev("document.querySelectorAll('#inner .trow').length")
            rows = int(r) if isinstance(r, (int, float)) or str(r).isdigit() else 0
            if rows:
                break
        except Exception:
            pass
    assert rows > 0, "搜索没有返回歌曲行"
    for _ in range(20):
        try:
            if c.ev("(()=>{const i=document.querySelector('#inner .trow img');return !!i && i.complete && i.naturalWidth>0})()"):
                break
        except Exception:
            pass
        time.sleep(0.25)
    time.sleep(0.8)

    before = back_state(c)
    assert before["op"] == "0" or "on" not in before["cls"].split(), before

    c.ev("document.querySelector('#inner .trow').click()")
    for _ in range(20):
        time.sleep(0.2)
        if c.ev("document.getElementById('player').classList.contains('on')"):
            break
    time.sleep(0.6)
    after = back_state(c)
    player_cls = c.ev("document.getElementById('player').className")
    print("DEBUG player:", player_cls, "back:", after)
    assert "on" in after["cls"].split() and float(after["op"]) > 0.9, after
    assert after["aria"] == "false", after
    c.shot("music-search-player-back")

    c.ev("document.getElementById('backBtn').click()")
    time.sleep(0.8)
    closed = c.ev("!document.getElementById('player').classList.contains('on')")
    assert closed, "播放页返回未关闭"
    print("PASS search -> player back capsule visible:", after)
    print("PASS back click closes player")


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
