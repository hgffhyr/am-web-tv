#!/usr/bin/env python3
"""Apple TV 播放器「信息」行真实片源回归（CDP）。

用 Apple 官方 BipBop 720p60 媒体清单播放，断言：
1. 信息行显示真实分辨率 720p，不是写死的 4K / 杜比视界 / 25fps；
2. 媒体清单没有 FRAME-RATE 时，通过实际播放帧数测出 60fps；
3. 信息值与 video.videoWidth / videoHeight 一致。

默认连 9333 无头 Edge，8787 服务需已启动。
"""
import os
import re
import sys
import time

os.environ.setdefault("CDP_PORT", "9333")
from e2e_cdp import CDP, ERRORS  # noqa: E402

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

    c.ev("ATV.play({id:'stream-info-test',title:'真实片源测试',src:'%s'})" % STREAM)
    time.sleep(1.5)
    # 测试页没有用户手势，静音后才允许自动播放；真实 App 由点击触发
    c.ev("document.getElementById('pv').muted=true; document.getElementById('pv').play()")

    playing = False
    for _ in range(60):
        time.sleep(0.5)
        try:
            v = c.ev("(()=>{const v=document.getElementById('pv');return {rs:v.readyState,ct:v.currentTime}})()")
            if v["rs"] >= 2 and v["ct"] > 0.5:
                playing = True
                break
        except Exception:
            pass
    assert playing, "公开测试片源未出画面"

    c.cmd("Input.dispatchKeyEvent", {"type": "keyDown", "key": "ArrowUp", "windowsVirtualKeyCode": 38, "nativeVirtualKeyCode": 38})
    c.cmd("Input.dispatchKeyEvent", {"type": "keyUp", "key": "ArrowUp", "windowsVirtualKeyCode": 38, "nativeVirtualKeyCode": 38})
    time.sleep(0.5)

    info = None
    for _ in range(30):
        time.sleep(0.5)
        info = c.ev("""(()=>{const v=document.getElementById('pv');
          return {on:document.getElementById('psheet').classList.contains('on'),
            text:(document.querySelector('#psRows .psrow[data-ps="info"] .v')||{}).textContent,
            w:v.videoWidth,h:v.videoHeight,rs:v.readyState,ct:v.currentTime}})()""")
        if info and info.get("on") and re.search(r"\\d+fps", info.get("text") or ""):
            break
    assert info and info.get("on"), info
    text = info.get("text") or ""
    assert info["w"] == 1280 and info["h"] == 720, info
    assert text.startswith("720p"), text
    assert re.search(r"60fps", text), text
    assert "4K" not in text and "25fps" not in text, text
    c.shot("atv-stream-info-real")
    assert not ERRORS, ERRORS[-3:]
    print("PASS atv stream info: %s (video %dx%d, %.1fs)" % (text, info["w"], info["h"], info["ct"]))
    print("shot: test-script/shots/atv-stream-info-real.png")


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print("FAIL", e)
        sys.exit(1)
