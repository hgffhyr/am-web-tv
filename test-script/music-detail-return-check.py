#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""歌单详情 → 播放页 → 返回歌单详情的转场回归。

覆盖：
1. 点主页歌单卡进入 #detail，点曲目行进播放页；
2. 点右上角返回时，封面从播放页飞回 #detail 封面，#detail 在下面淡入；
3. 560ms 后回到 #detail，曲目焦点仍在，播放器完全退场。
"""
import json
import os
import time
import urllib.request

os.environ.setdefault("CDP_PORT", "9335")
import e2e_cdp  # noqa: E402
from e2e_cdp import CDP  # noqa: E402

BASE = os.environ.get("APP_BASE", "http://127.0.0.1:8787")


def _target():
    pages = [t for t in json.load(urllib.request.urlopen(
        "http://127.0.0.1:%s/json/list" % os.environ["CDP_PORT"])) if t.get("type") == "page"]
    for t in pages:
        if "/index.html" in (t.get("url") or ""):
            return t
    return pages[0]


def click(c, x, y, wait=0.35):
    for typ in ("mouseMoved", "mousePressed", "mouseReleased"):
        p = {"type": typ, "x": x, "y": y}
        if typ != "mouseMoved":
            p.update({"button": "left", "clickCount": 1})
        c.cmd("Input.dispatchMouseEvent", p)
    time.sleep(wait)


def main():
    e2e_cdp.target = _target
    c = CDP()
    c.cmd("Emulation.setDeviceMetricsOverride", {
        "width": 1920, "height": 1080, "deviceScaleFactor": 1, "mobile": False,
    })
    c.cmd("Page.navigate", {"url": BASE + "/index.html"})
    for _ in range(60):
        time.sleep(0.4)
        if c.ev("!!document.querySelector('#inner .card')"):
            break
    time.sleep(2.2)      # 等启动遮罩退出，否则第一下点击落在 splash 上
    c.mute_audio()
    card = c.ev("""(()=>{const e=document.querySelector('#inner .card');
      if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,id:e.dataset.id}})()""")
    assert card, "首页没有歌单卡"
    click(c, card["x"], card["y"], wait=0.8)
    for _ in range(40):
        time.sleep(0.4)
        if c.ev("document.querySelectorAll('#d-tracks .tr').length>0"):
            break
    st = c.ev("({detail:document.getElementById('detail').className,rows:document.querySelectorAll('#d-tracks .tr').length,cover:document.querySelectorAll('#detail .cover img').length})")
    assert "on" in st["detail"].split() and st["rows"] > 0 and st["cover"] == 1, st

    row = c.ev("""(()=>{const e=document.querySelectorAll('#d-tracks .tr')[1]||document.querySelector('#d-tracks .tr');
      if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,i:e.dataset.i}})()""")
    assert row, "详情页没有曲目行"
    click(c, row["x"], row["y"], wait=0.8)
    st = c.ev("({player:document.getElementById('player').className,detail:document.getElementById('detail').className})")
    assert "on" in st["player"].split() and not st["detail"], st

    back = c.ev("""(()=>{const e=document.getElementById('backBtn');
      if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,on:e.classList.contains('on')}})()""")
    assert back and back["on"], back
    click(c, back["x"], back["y"], wait=0.02)
    time.sleep(0.10)
    mid = c.ev("""(()=>{const p=document.getElementById('player'),d=document.getElementById('detail');
      return {player:p.className,detail:d.className,pz:getComputedStyle(p).zIndex,
        dz:getComputedStyle(d).zIndex,popacity:getComputedStyle(p).opacity,
        dopacity:getComputedStyle(d).opacity,covers:document.querySelectorAll('.return-cover').length,
        back:document.getElementById('backBtn').className}})()""")
    assert "returning" in mid["player"].split(), mid
    assert "returning" in mid["detail"].split(), mid
    assert mid["pz"] == "45" and mid["dz"] == "29", mid
    assert mid["covers"] == 1, mid
    assert "on" not in mid["back"].split(), mid
    c.shot("music-detail-return-mid")

    time.sleep(0.7)
    end = c.ev("""(()=>{const p=document.getElementById('player'),d=document.getElementById('detail');
      return {player:p.className,detail:d.className,focus:document.querySelectorAll('#d-tracks .tr.focus').length,
        back:document.getElementById('backBtn').className,covers:document.querySelectorAll('.return-cover').length}})()""")
    assert "on" not in end["player"].split(), end
    assert "on" in end["detail"].split() and "returning" not in end["detail"].split(), end
    assert end["focus"] == 1 and end["covers"] == 0, end
    assert "on" in end["back"].split(), end
    c.shot("music-detail-return-end")
    print("PASS 歌单详情 → 播放页 → 返回：封面回位、曲目焦点保留、播放器退场")


if __name__ == "__main__":
    main()
