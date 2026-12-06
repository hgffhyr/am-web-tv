#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""播放列表 Cover Flow 拖动回归（module_music_contract.md §6.39）

覆盖：
1. 播放页打开播放列表，初始为中间正面、两侧后退的 Cover Flow；
2. 按住页面任意位置向左拖，右侧歌曲滑到中间，松手吸附且不误触播放；
3. 回主页再从「播放列表」入口打开，同样可拖；
4. 不拖动时点卡片仍然能正常播放。
"""
import json
import os
import sys
import time
import urllib.request

os.environ.setdefault("CDP_PORT", "9335")
import e2e_cdp  # noqa: E402
from e2e_cdp import CDP  # noqa: E402

BASE = os.environ.get("APP_BASE", "http://127.0.0.1:8787")
C = None


def _target():
    pages = [t for t in json.load(urllib.request.urlopen(
        "http://127.0.0.1:%s/json/list" % os.environ["CDP_PORT"])) if t.get("type") == "page"]
    for t in pages:
        if "/index.html" in (t.get("url") or ""):
            return t
    return pages[0]


def click(c, x, y):
    for typ in ("mouseMoved", "mousePressed", "mouseReleased"):
        p = {"type": typ, "x": x, "y": y}
        if typ != "mouseMoved":
            p.update({"button": "left", "clickCount": 1})
        c.cmd("Input.dispatchMouseEvent", p)
    time.sleep(0.5)


def drag(c, x0, y0, x1, steps=6):
    c.cmd("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": x0, "y": y0})
    c.cmd("Input.dispatchMouseEvent", {"type": "mousePressed", "x": x0, "y": y0,
                                       "button": "left", "clickCount": 1})
    for i in range(1, steps + 1):
        x = x0 + (x1 - x0) * i / steps
        c.cmd("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": x, "y": y0,
                                            "button": "left", "buttons": 1})
        time.sleep(0.08)
    c.cmd("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": x1, "y": y0,
                                        "button": "left", "clickCount": 1})
    time.sleep(1.2)


def pl_state(c):
    return c.ev("""(()=>{const ps=[...document.querySelectorAll('#pl-row .pl-card')];
      const f=ps.findIndex(x=>x.classList.contains('focus'));
      return {pl:document.getElementById('pl').className,cards:ps.length,focus:f,
        row:document.getElementById('pl-row').style.transform,
        first:ps[0]?ps[0].style.transform:'', src:document.getElementById('au').currentSrc,
        view:document.getElementById('pl-view').className,
        player:document.getElementById('player').className}})()""")


def open_from_search(c):
    c.ev("document.getElementById('au').muted=true")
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
    time.sleep(1.2)


def main():
    global C
    e2e_cdp.target = _target
    c = CDP()
    C = c
    c.cmd("Emulation.setDeviceMetricsOverride", {
        "width": 1920, "height": 1080, "deviceScaleFactor": 1, "mobile": False,
    })
    c.cmd("Page.navigate", {"url": BASE + "/index.html"})
    for _ in range(40):
        time.sleep(0.3)
        if c.ev("document.querySelectorAll('#inner .card').length > 5"):
            break
    open_from_search(c)
    c.ev("document.getElementById('tab-plist').click()")
    time.sleep(1.2)
    s0 = pl_state(c)
    assert s0["pl"] == "on level1" and s0["cards"] == 30, s0
    assert "rotateY(" in s0["first"], "初始卡片没有 Cover Flow 3D: %r" % s0
    for _ in range(30):
        time.sleep(0.2)
        if c.ev("(()=>{const i=document.querySelector('#pl-row .pl-card.focus img');return !!(i&&i.complete&&i.naturalWidth)})()"):
            break
    c.shot("music-coverflow-player")

    src0 = s0["src"]
    time.sleep(0.4)
    # 从卡片下方的空白处按起，验证“按住任意位置”都能拖
    drag(c, 960, 850, 600, 7)
    s1 = pl_state(c)
    assert s1["pl"] == "on level1" and s1["focus"] > s0["focus"], (s0, s1)
    assert s1["src"] == src0, "拖动后误触播放: %r -> %r" % (src0, s1["src"])

    # 回主页：Esc 收列表 → 返回键退播放页 → 从主页「播放列表」入口再打开
    c.cmd("Input.dispatchKeyEvent", {"type": "keyDown", "key": "Escape",
                                     "code": "Escape", "windowsVirtualKeyCode": 27,
                                     "nativeVirtualKeyCode": 27})
    c.cmd("Input.dispatchKeyEvent", {"type": "keyUp", "key": "Escape",
                                     "code": "Escape", "windowsVirtualKeyCode": 27,
                                     "nativeVirtualKeyCode": 27})
    time.sleep(0.8)
    c.ev("document.getElementById('backBtn').click()")
    time.sleep(1.0)
    c.ev("document.getElementById('tab-plist').click()")
    time.sleep(1.2)
    h0 = pl_state(c)
    assert h0["pl"] == "on level1" and h0["cards"] == 30, h0
    drag(c, 960, 540, 600, 7)
    h1 = pl_state(c)
    assert h1["pl"] == "on level1" and h1["focus"] != h0["focus"], (h0, h1)
    c.shot("music-coverflow-home")

    # 松手后点一张可见的卡片，应该照旧进播放页并切歌
    box = c.ev("""(()=>{const ps=[...document.querySelectorAll('#pl-row .pl-card')];
      const f=ps.findIndex(y=>y.classList.contains('focus'));
      const cand=ps.map((e,i)=>({e,i,r:e.getBoundingClientRect()}))
        .filter(o=>o.i!==f && o.r.left>80 && o.r.right<1840 && o.r.top>80 && o.r.bottom<900);
      for(const o of cand){
        const h=document.elementFromPoint(o.r.x+o.r.width/2,o.r.y+o.r.height/2);
        if(h && (h.tagName==='IMG' || h.closest('.pl-card'))){
          return {x:o.r.x+o.r.width/2,y:o.r.y+o.r.height/2,hit:h.tagName+'.'+h.className};
        }
      }
      return null})()""")
    assert box, "找不到可见可点的播放列表卡片"
    click(c, box["x"], box["y"])
    time.sleep(1.2)
    after = c.ev("({player:document.getElementById('player').className,src:document.getElementById('au').currentSrc,pl:document.getElementById('pl').className})")
    assert "on" in after["player"].split() and not after["pl"], after
    print("PASS Cover Flow：播放页/主页入口拖动、吸附、点击播放全部通过")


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
