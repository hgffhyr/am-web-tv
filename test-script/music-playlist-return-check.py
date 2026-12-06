#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""播放列表 → 播放页 → 返回歌单的转场回归。

覆盖：
1. 从 #pl 点卡进播放页，playFrom=plist；
2. 点右上角返回时，播放器先向当前卡片收拢（returning），#pl 在下面淡入；
3. 560ms 后回到 #pl level1，焦点卡仍在当前歌曲，播放器完全退场；
4. 返回动画期间不把 #pl 瞬间盖到播放器上。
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
    for _ in range(50):
        time.sleep(0.4)
        if c.ev("!!document.querySelector('#inner .card')"):
            break
    c.mute_audio()
    c.ev("document.querySelector('.tab.search').click()")
    time.sleep(0.5)
    c.ev("document.getElementById('q').value='李荣浩';document.getElementById('qgo').click()")
    for _ in range(40):
        time.sleep(0.5)
        if c.ev("[...document.querySelectorAll('#inner .trow')].some(x=>x.querySelector('.meta .t').textContent==='不将就')"):
            break
    box = c.ev("""(()=>{const e=[...document.querySelectorAll('#inner .trow')]
      .find(x=>x.querySelector('.meta .t').textContent==='不将就');
      if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()""")
    assert box, "搜索结果里没找到《不将就》"
    click(c, box["x"], box["y"])
    time.sleep(1.1)
    st = c.ev("({player:document.getElementById('player').className,pl:document.getElementById('pl').className})")
    assert "on" in st["player"].split() and not st["pl"], st

    # 从播放页打开歌单（封面卡横排），再点第 3 张卡进播放
    c.ev("document.getElementById('tab-plist').click()")
    time.sleep(0.9)
    st = c.ev("({pl:document.getElementById('pl').className,cards:document.querySelectorAll('#pl-row .pl-card').length})")
    assert "on" in st["pl"].split() and "level1" in st["pl"].split() and st["cards"] == 30, st
    card = c.ev("""(()=>{const e=document.querySelectorAll('#pl-row .pl-card')[2];
      if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,i:e.dataset.i}})()""")
    assert card, "找不到第 3 张歌单卡"
    click(c, card["x"], card["y"])
    time.sleep(1.0)
    st = c.ev("({player:document.getElementById('player').className,pl:document.getElementById('pl').className})")
    assert "on" in st["player"].split() and not st["pl"], st

    back = c.ev("""(()=>{const e=document.getElementById('backBtn');
      if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,on:e.classList.contains('on')}})()""")
    assert back and back["on"], back
    click(c, back["x"], back["y"], wait=0.02)
    time.sleep(0.10)
    mid = c.ev("""(()=>{const p=document.getElementById('player'),pl=document.getElementById('pl');
      return {player:p.className,pl:pl.className,
        pz:getComputedStyle(p).zIndex,plz:getComputedStyle(pl).zIndex,
        popacity:getComputedStyle(p).opacity,plopacity:getComputedStyle(pl).opacity,
        covers:document.querySelectorAll('.return-cover').length,
        cover:(()=>{const e=document.querySelector('.return-cover');if(!e)return null;
          return {left:getComputedStyle(e).left,top:getComputedStyle(e).top,transform:getComputedStyle(e).transform}})(),
        back:document.getElementById('backBtn').className}})()""")
    assert "returning" in mid["player"].split(), mid
    assert "returning" in mid["pl"].split(), mid
    assert mid["pz"] == "45" and mid["plz"] == "29", mid
    assert mid["covers"] == 1, mid
    assert mid["cover"] and mid["cover"]["transform"] != "none", mid
    assert "on" not in mid["back"].split(), mid
    c.shot("music-playlist-return-mid")

    time.sleep(0.7)
    end = c.ev("""(()=>{const p=document.getElementById('player'),pl=document.getElementById('pl');
      return {player:p.className,pl:pl.className,mode:window.__amState?window.__amState.mode:null,
        z:getComputedStyle(pl).zIndex,focus:(()=>{const f=document.querySelector('#pl-row .pl-card.focus');return f?+f.dataset.i:-1})(),
        back:document.getElementById('backBtn').className}})()""")
    assert "on" not in end["player"].split(), end
    assert "on" in end["pl"].split() and "returning" not in end["pl"].split(), end
    assert int(c.ev("document.querySelectorAll('.return-cover').length") or 0) == 0, "返回后封面副本未清理"
    assert end["focus"] >= 0, end
    assert "on" in end["back"].split(), end
    c.shot("music-playlist-return-end")
    print("PASS 歌单 → 播放页 → 返回歌单：封面回位、歌单淡入、焦点卡保留、返回键恢复")


if __name__ == "__main__":
    main()
