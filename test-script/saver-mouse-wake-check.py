#!/usr/bin/env python3
"""Aerial 屏保/休眠壁纸：鼠标移动必须退出屏保（CDP）。"""
import os
import sys
import time

os.environ.setdefault("CDP_PORT", "9333")
from e2e_cdp import CDP  # noqa: E402


def state(c):
    return c.ev("""(()=>{const s=document.getElementById('saver');return {
      cls:s.className, display:getComputedStyle(s).display,
      video:(document.getElementById('sVideo')||{}).className||'',
      photo:(document.getElementById('sPhoto')||{}).className||''
    }})()""")


def main():
    c = CDP()
    c.cmd("Page.bringToFront")
    c.cmd("Emulation.setDeviceMetricsOverride", {
        "width": 1920, "height": 1080, "deviceScaleFactor": 1, "mobile": False,
    })
    c.cmd("Page.navigate", {"url": "http://127.0.0.1:8787/"})
    ready = False
    for _ in range(60):
        time.sleep(0.3)
        try:
            ready = c.ev("typeof openSaver === 'function' && document.querySelectorAll('.tile').length > 0")
            if ready:
                break
        except Exception:
            pass
    assert ready, "Aerial 桌面未就绪"

    c.ev("openSaver()")
    time.sleep(0.6)
    opened = state(c)
    assert "open" in opened["cls"].split() and opened["display"] == "block", opened
    c.shot("saver-mouse-wake-before")

    c.cmd("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": 960, "y": 540, "button": "none"})
    time.sleep(0.5)
    after = state(c)
    assert "open" not in after["cls"].split() and after["display"] == "none", after
    c.shot("saver-mouse-wake-after")
    print("PASS saver mouse wake:", opened, "->", after)


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print("FAIL", e)
        sys.exit(1)
