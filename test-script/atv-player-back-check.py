#!/usr/bin/env python3
"""播放器返回键：右上角、主页同款玻璃胶囊（CDP）。"""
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

    c.ev("ATV.play({id:'back-style-test',title:'火影忍者剧场版：忍者之路',subtitle:'第 1 集 · HD中字',src:'%s'})" % STREAM)
    time.sleep(1.6)
    c.ev("document.getElementById('pv').muted=true; document.getElementById('pv').play()")
    time.sleep(1.2)
    c.cmd("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": 960, "y": 540, "button": "none"})
    time.sleep(0.25)
    geo = c.ev("""(()=>{
      const b=document.querySelector('.p-top .back');
      const r=b.getBoundingClientRect(), s=getComputedStyle(b);
      return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,radius:s.borderRadius,
              paths:b.querySelectorAll('svg path').length,op:s.opacity,
              bg:s.backgroundColor};
    })()""")
    assert geo and geo["right"] > 1650, geo
    assert 80 <= geo["w"] <= 96 and 54 <= geo["h"] <= 66, geo
    assert geo["y"] < 140, geo
    assert "30px" in geo["radius"], geo
    assert geo["paths"] == 2, geo
    assert float(geo["op"]) > 0.9, geo
    c.shot("atv-player-back-right")
    print("PASS player back capsule:", geo)

    x = geo["x"] + geo["w"] / 2
    y = geo["y"] + geo["h"] / 2
    c.cmd("Input.dispatchMouseEvent", {"type": "mousePressed", "x": x, "y": y, "button": "left", "clickCount": 1})
    c.cmd("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": x, "y": y, "button": "left", "clickCount": 1})
    time.sleep(0.6)
    closed = c.ev("!document.getElementById('player').classList.contains('on')")
    assert closed, "点击返回未关闭播放器"
    print("PASS player back click closes player")


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print("FAIL", e)
        sys.exit(1)
