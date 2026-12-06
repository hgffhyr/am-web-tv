#!/usr/bin/env python3
"""Apple TV 鼠标悬停磁贴放大回归（CDP）。

默认连 9333 上的独立无头 Edge：
  msedge --headless=new --disable-gpu --remote-debugging-port=9333 --user-data-dir=%TEMP%\atv-card-hover about:blank

断言：
1. 鼠标移到货架卡片上，transform scale 1.045、投影出现、z-index 4、海报 brightness 1.06；
2. 移开后 transform/box-shadow 复位；
3. 键盘焦点 .f 优先，hover 时仍保持 scale 1.08 + 4px 白环，不会被 hover 缩小。
"""
import os
import sys
import time

os.environ.setdefault("CDP_PORT", "9333")
from e2e_cdp import CDP, ERRORS  # noqa: E402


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
            ready = c.ev("!!window.ATV && ATV.items().length > 100 && !document.getElementById('splash')")
            if ready:
                break
        except Exception:
            pass
    assert ready, "Apple TV 目录未就绪"
    time.sleep(0.35)

    def ev(expr):
        return c.ev(expr)

    ev("document.querySelector('.rail').scrollIntoView({block:'center'})")
    time.sleep(0.3)
    p = ev("""(()=>{const el=document.querySelector('.rail .card');const r=el.getBoundingClientRect();
      return {x:r.x+r.width/2,y:r.y+r.height/2}})()""")

    def card():
        return ev("""(()=>{const el=document.querySelector('.rail .card'),cs=getComputedStyle(el);
          return {tr:cs.transform,shadow:cs.boxShadow,z:cs.zIndex,
            art:getComputedStyle(el.querySelector('.art')).filter,cls:el.className}})()""")

    c.cmd("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": p["x"], "y": p["y"], "button": "none"})
    time.sleep(0.36)
    h = card()
    assert "matrix(1.045" in h["tr"], h
    assert "rgba(0, 0, 0, 0.56)" in h["shadow"] and h["z"] == "4", h
    assert h["art"] == "brightness(1.06)", h
    c.shot("atv-card-hover")

    c.cmd("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": 1500, "y": 1000, "button": "none"})
    time.sleep(0.36)
    off = card()
    assert off["tr"] == "none" and off["shadow"] == "none", off

    c.ev("document.querySelector('.rail .card').classList.add('f')")
    c.cmd("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": p["x"], "y": p["y"], "button": "none"})
    time.sleep(0.36)
    f = card()
    assert "matrix(1.08" in f["tr"], f
    assert "rgb(255, 255, 255)" in f["shadow"], f
    c.shot("atv-card-hover-focus")

    assert not ERRORS, ERRORS[-3:]
    print("PASS atv card hover: 1.045 hover, focus 1.08 wins")
    print("shots: test-script/shots/atv-card-hover.png, atv-card-hover-focus.png")


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print("FAIL", e)
        sys.exit(1)
