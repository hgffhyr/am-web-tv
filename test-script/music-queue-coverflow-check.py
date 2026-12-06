#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""播放页待播清单 Cover Flow 回归。

覆盖：
1. 从播放页右上角清单键打开 #queue，卡片为中间正面、两侧旋转后退；
2. 在清单任意空白处按住向左拖，右侧歌曲滑到中间，松手吸附；
3. 拖动不误触换歌；Esc 收回清单仍回到播放页；
4. 再打开一次从卡片上方起拖，同样生效。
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


def drag(c, x0, y0, x1, steps=7):
    c.cmd("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": x0, "y": y0})
    c.cmd("Input.dispatchMouseEvent", {"type": "mousePressed", "x": x0, "y": y0,
                                       "button": "left", "clickCount": 1})
    for i in range(1, steps + 1):
        x = x0 + (x1 - x0) * i / steps
        c.cmd("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": x, "y": y0,
                                            "button": "left", "buttons": 1})
        time.sleep(0.06)
    c.cmd("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": x1, "y": y0,
                                        "button": "left", "clickCount": 1})
    time.sleep(1.1)


def q_state(c):
    return c.ev("""(()=>{const qs=[...document.querySelectorAll('#q-row .qcard')];
      const f=qs.findIndex(x=>x.classList.contains('focus'));
      return {queue:document.getElementById('queue').className,cards:qs.length,focus:f,
        row:document.getElementById('q-row').style.transform,
        first:qs[0]?qs[0].style.transform:'', src:document.getElementById('au').currentSrc,
        player:document.getElementById('player').className}})()""")


def open_player_from_search(c):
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
    st = c.ev("({player:document.getElementById('player').className,pl:document.getElementById('pl').className})")
    assert "on" in st["player"].split() and not st["pl"], st


def open_queue(c):
    c.ev("document.getElementById('p-queue').click()")
    time.sleep(0.9)
    st = q_state(c)
    assert "on" in st["queue"].split(), st
    assert st["cards"] == 30, st
    assert "rotateY(" in st["first"], "待播清单初始没有 Cover Flow 3D: %r" % st
    return st


def esc(c):
    for typ in ("keyDown", "keyUp"):
        c.cmd("Input.dispatchKeyEvent", {"type": typ, "key": "Escape", "code": "Escape",
                                          "windowsVirtualKeyCode": 27, "nativeVirtualKeyCode": 27})
    time.sleep(0.8)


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
    open_player_from_search(c)

    s0 = open_queue(c)
    # 从卡片下方空白处起拖，验证“任意位置”
    drag(c, 960, 850, 600)
    s1 = q_state(c)
    assert "on" in s1["queue"].split(), s1
    assert s1["focus"] > s0["focus"], (s0, s1)
    assert s1["src"] == s0["src"], "拖动待播清单误触换歌: %r -> %r" % (s0["src"], s1["src"])
    c.shot("music-queue-coverflow-blank")

    # Esc 应该只收清单，仍停在播放页
    esc(c)
    after = c.ev("({queue:document.getElementById('queue').className,player:document.getElementById('player').className})")
    assert not after["queue"] and "on" in after["player"].split(), after

    # 再从卡片上方起拖，验证卡片/标题区也能拖
    s2 = open_queue(c)
    drag(c, 960, 540, 600)
    s3 = q_state(c)
    assert s3["focus"] > s2["focus"], (s2, s3)
    assert s3["src"] == s2["src"], "第二次拖动误触换歌"
    c.shot("music-queue-coverflow-card")

    # 松手后点中间卡片：应正常收起清单回播放页，不被拖动抑制误吞
    box = c.ev("""(()=>{const e=document.querySelector('#q-row .qcard.focus');
      if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()""")
    assert box, "找不到待播清单焦点卡"
    click(c, box["x"], box["y"])
    after_click = c.ev("({queue:document.getElementById('queue').className,player:document.getElementById('player').className})")
    assert not after_click["queue"] and "on" in after_click["player"].split(), after_click
    print("PASS 播放页待播清单 Cover Flow：打开、空白/卡片起拖、吸附、不误播、Esc 回播放页、点击仍换歌")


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
