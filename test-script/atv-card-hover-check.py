#!/usr/bin/env python3
"""Apple TV 鼠标悬停磁贴放大回归（CDP）。

默认连 9333 上的独立无头 Edge：
  msedge --headless=new --disable-gpu --remote-debugging-port=9333 --user-data-dir=%TEMP%\atv-card-hover about:blank

断言（完全对齐 Music 磁贴）：
1. 鼠标移到货架卡片上，卡片 scale 1.045、4px 白环、z-index 6、海报内部 img scale 1.04；
2. 移开后 transform/box-shadow/img 复位；
3. 键盘焦点 .f 同样 1.045 + 4px 白环 + img 1.04，hover 不覆盖焦点。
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
            art:getComputedStyle(el.querySelector('.art')).filter,
            img:getComputedStyle(el.querySelector('.art img')).transform,cls:el.className}})()""")

    c.cmd("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": p["x"], "y": p["y"], "button": "none"})
    time.sleep(0.55)
    h = card()
    assert "matrix(1.045" in h["tr"], h
    assert "rgb(255, 255, 255)" in h["shadow"] and h["z"] == "6", h
    assert h["art"] == "none", h
    assert "matrix(1.04" in h["img"], h
    c.shot("atv-card-hover")

    c.cmd("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": 1500, "y": 1000, "button": "none"})
    time.sleep(0.55)
    off = card()
    assert off["tr"] == "none" and off["shadow"] == "none" and off["img"] == "none", off

    c.ev("document.querySelector('.rail .card').classList.add('f')")
    c.cmd("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": p["x"], "y": p["y"], "button": "none"})
    time.sleep(0.55)
    f = card()
    assert "matrix(1.045" in f["tr"], f
    assert "rgb(255, 255, 255)" in f["shadow"], f
    assert "matrix(1.04" in f["img"], f
    c.shot("atv-card-hover-focus")

    # 用户截图里的电影海报：泰坦尼克号单独验证一次，白环和内图放大同样生效
    c.ev("""(()=>{const cs=[...document.querySelectorAll('.rail .card.poster')];
      const el=cs.find(e=>e.textContent.includes('泰坦尼克号'))||cs[2];
      el.scrollIntoView({block:'center',inline:'center'});return true})()""")
    time.sleep(0.5)
    p2 = ev("""(()=>{const cs=[...document.querySelectorAll('.rail .card.poster')];
      const el=cs.find(e=>e.textContent.includes('泰坦尼克号'))||cs[2];
      const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()""")
    c.cmd("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": p2["x"], "y": p2["y"], "button": "none"})
    time.sleep(0.55)
    poster = ev("""(()=>{const cs=[...document.querySelectorAll('.rail .card.poster')];
      const el=cs.find(e=>e.textContent.includes('泰坦尼克号'))||cs[2];const s=getComputedStyle(el);
      return {tr:s.transform,shadow:s.boxShadow,z:s.zIndex,
        img:getComputedStyle(el.querySelector('.art img')).transform}})()""")
    assert "matrix(1.045" in poster["tr"], poster
    assert "rgb(255, 255, 255)" in poster["shadow"] and poster["z"] == "6", poster
    assert "matrix(1.04" in poster["img"], poster
    c.shot("atv-card-hover-poster")

    assert not ERRORS, ERRORS[-3:]
    print("PASS atv card hover: Music-style 1.045 + 4px ring + inner img 1.04 (wide + poster)")
    print("shots: test-script/shots/atv-card-hover.png, atv-card-hover-focus.png, atv-card-hover-poster.png")


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print("FAIL", e)
        sys.exit(1)
