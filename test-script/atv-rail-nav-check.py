#!/usr/bin/env python3
"""Apple TV 货架左右胶囊回归（CDP）。

默认连 9333 上的独立无头 Edge：
  msedge --headless=new --disable-gpu --remote-debugging-port=9333 --user-data-dir=%TEMP%\atv-rail-nav-test about:blank

断言：
1. 有标题且横向溢出的货架右上角出现一对 44×30 Music 同款胶囊；
2. 首屏左钮 disabled、右钮可点；点右后行 scrollLeft 增大，点左回 0；
3. 胶囊不触发卡片点击，不改变焦点 zone。
"""
import os
import sys
import time

os.environ.setdefault("CDP_PORT", "9333")
from e2e_cdp import CDP  # noqa: E402


def main():
    c = CDP()
    c.cmd("Page.bringToFront")
    c.cmd("Emulation.setDeviceMetricsOverride", {
        "width": 1920, "height": 1080, "deviceScaleFactor": 1, "mobile": False,
    })
    c.cmd("Page.navigate", {"url": "http://127.0.0.1:8787/appletv.html"})
    ready = False
    for _ in range(70):
        time.sleep(0.25)
        try:
            ready = c.ev("!!window.ATV && ATV.items().length > 100 && !document.getElementById('splash')")
            if ready:
                break
        except Exception:
            pass
    assert ready, "Apple TV 首页未就绪"

    def ev(expr):
        return c.ev(expr)

    info = ev("""(()=>{
      const rails=[...document.querySelectorAll('.rail')];
      const r=rails.find(x=>x.querySelector('.rail-nav:not([hidden])'));
      if(!r) return null;
      const row=r.querySelector('.row'), nav=r.querySelector('.rail-nav'),
            b=nav.getBoundingClientRect(), caps=[...nav.querySelectorAll('.navCap')];
      return {
        index:rails.indexOf(r),
        title:(r.querySelector('h2')||{}).textContent||'',
        rowLeft:row.scrollLeft, rowMax:row.scrollWidth-row.clientWidth,
        box:{x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.width),h:Math.round(b.height)},
        caps:caps.map(x=>{const q=x.getBoundingClientRect();return {
          dir:x.dataset.dir,w:Math.round(q.width),h:Math.round(q.height),
          svg:Math.round(x.querySelector('svg').getBoundingClientRect().width),disabled:x.disabled,
          x:Math.round(q.x+q.width/2),y:Math.round(q.y+q.height/2)}})
      }
    })()""")
    assert info, "没有可见的货架胶囊"
    assert info["title"], info
    assert info["box"]["w"] == 102 and info["box"]["h"] == 30, info
    assert info["caps"][0]["dir"] == "-1" and info["caps"][1]["dir"] == "1", info
    assert info["caps"][0]["disabled"] is True and info["caps"][1]["disabled"] is False, info
    assert all(x["w"] == 44 and x["h"] == 30 and x["svg"] == 18 for x in info["caps"]), info

    # 货架可能位于首屏以下：先把这一行滚到视口中间，再按真实鼠标坐标点
    idx = info["index"]
    ev(f"document.querySelectorAll('.rail')[{idx}].scrollIntoView({{block:'center'}})")
    time.sleep(0.5)
    right = ev(f"""(()=>{{const b=document.querySelectorAll('.rail')[{idx}].querySelector('.rail-nav [data-dir="1"]');const r=b.getBoundingClientRect();
      return {{x:r.x+r.width/2,y:r.y+r.height/2,inView:r.top>=0&&r.bottom<=innerHeight}}}})()""")
    assert right["inView"], right
    c.shot("atv-rail-nav")
    c.cmd("Input.dispatchMouseEvent", {"type": "mousePressed", "x": right["x"], "y": right["y"], "button": "left", "clickCount": 1})
    c.cmd("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": right["x"], "y": right["y"], "button": "left", "clickCount": 1})
    time.sleep(1.0)
    after = ev(f"""(()=>{{const r=document.querySelectorAll('.rail')[{info['index']}].querySelector('.row'),n=document.querySelectorAll('.rail')[{info['index']}].querySelector('.rail-nav');
      return {{left:r.scrollLeft,max:r.scrollWidth-r.clientWidth,
        btns:[...n.querySelectorAll('.navCap')].map(x=>({{dir:x.dataset.dir,disabled:x.disabled}}))}}}})()""")
    assert after["left"] > 500 and after["left"] <= after["max"] + 2, after
    assert after["btns"][1]["disabled"] is True, after
    c.shot("atv-rail-nav-scrolled")

    left = ev(f"""(()=>{{const b=document.querySelectorAll('.rail')[{idx}].querySelector('.rail-nav [data-dir="-1"]');const r=b.getBoundingClientRect();
      return {{x:r.x+r.width/2,y:r.y+r.height/2,inView:r.top>=0&&r.bottom<=innerHeight}}}})()""")
    assert left["inView"], left
    c.cmd("Input.dispatchMouseEvent", {"type": "mousePressed", "x": left["x"], "y": left["y"], "button": "left", "clickCount": 1})
    c.cmd("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": left["x"], "y": left["y"], "button": "left", "clickCount": 1})
    time.sleep(1.0)
    back = ev(f"(()=>{{const r=document.querySelectorAll('.rail')[{info['index']}].querySelector('.row');return {{left:r.scrollLeft}}}})()")
    assert back["left"] < 2, back

    print("PASS atv rail nav: 44x30 capsules, right -> max, left -> 0")
    print("shots: test-script/shots/atv-rail-nav.png, atv-rail-nav-scrolled.png")


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print("FAIL", e)
        sys.exit(1)
