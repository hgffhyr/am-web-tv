#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Apple TV 播放器：点主画面空白处按层级返回（module_appletv_contract.md）

复现：音效二级列表打开后，点左侧视频区不返回，面板一直挡着。
预期：第一次点空白收右侧音效列表，第二次点空白收底部信息层，播放器不退出。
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


def _target():
    pages = [t for t in json.load(urllib.request.urlopen(
        "http://127.0.0.1:%s/json/list" % os.environ["CDP_PORT"])) if t.get("type") == "page"]
    for t in pages:
        if "/appletv" in (t.get("url") or ""):
            return t
    for t in pages:
        if "127.0.0.1:8787" in (t.get("url") or ""):
            return t
    return pages[0]


def click(c, x, y):
    for typ in ("mouseMoved", "mousePressed", "mouseReleased"):
        p = {"type": typ, "x": x, "y": y}
        if typ != "mouseMoved":
            p.update({"button": "left", "clickCount": 1})
        c.cmd("Input.dispatchMouseEvent", p)
    time.sleep(0.45)


def state(c):
    return c.ev("""(()=>{
      const p=document.getElementById('player'), o=document.getElementById('pOpt'),
            s=document.getElementById('psheet');
      return {player:p.classList.contains('on'), opting:p.classList.contains('opting'),
              opt:o.classList.contains('on'), sheet:s.classList.contains('on'),
              zone:window.ATV.state().zone};
    })()""")


def main():
    e2e_cdp.target = _target
    c = CDP()
    c.cmd("Emulation.setDeviceMetricsOverride", {
        "width": 1920, "height": 1080, "deviceScaleFactor": 1, "mobile": False,
    })
    c.cmd("Page.navigate", {"url": BASE + "/appletv.html"})
    for _ in range(40):
        time.sleep(0.3)
        if c.ev("!!window.ATV"):
            break
    assert c.ev("!!window.ATV"), "appletv 未就绪"

    c.ev("ATV.play({id:'layer-test',title:'层级测试',duration:100})")
    for _ in range(20):
        time.sleep(0.2)
        if c.ev("document.getElementById('player').classList.contains('on')"):
            break
    assert c.ev("document.getElementById('player').classList.contains('on')"), "播放器未打开"

    c.ev("document.querySelector('#pCtl [data-p=sound]').click()")
    time.sleep(0.6)
    opened = state(c)
    assert opened["opt"] and opened["sheet"] and opened["zone"] == "popt", opened
    c.shot("appletv-layer-open")

    click(c, 300, 300)
    first = state(c)
    assert not first["opt"] and first["sheet"] and first["zone"] == "psheet", first
    print("PASS 点主画面空白：收右侧音效列表")

    click(c, 300, 300)
    second = state(c)
    assert not second["opt"] and not second["sheet"] and second["player"] and second["zone"] == "player", second
    print("PASS 再点主画面空白：收底部信息层，播放器保留")
    c.shot("appletv-layer-closed")


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print("FAIL", e)
        sys.exit(1)
