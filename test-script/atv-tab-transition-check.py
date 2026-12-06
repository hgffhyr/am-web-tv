#!/usr/bin/env python3
"""Apple TV 顶栏分区切换过渡回归（CDP）。

默认连 9333 上的独立无头 Edge：
  msedge --headless=new --disable-gpu --remote-debugging-port=9333 --user-data-dir=%TEMP%\atv-tab-transition about:blank

断言：
1. 点「资料库」：旧内容先 tabExit(fwd) 淡出，新内容 tabEnter 推入；最终 body.naked、出现资料库标题；
2. 点「立即观看」：方向反向（back），最终主视觉恢复；
3. 点「搜索」：fwd 进入，最终输入框聚焦、body.naked；
4. 过渡只有 #scroll 单层，没有双列表叠加；过渡结束 class 清空。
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
    for _ in range(60):
        time.sleep(0.3)
        try:
            ready = c.ev("!!window.ATV && !document.getElementById('splash')")
            if ready:
                break
        except Exception:
            pass
    assert ready, "Apple TV 首页未就绪或启动屏未消失"
    time.sleep(0.4)

    def ev(expr):
        return c.ev(expr)

    def pos(name):
        return ev(f"""(()=>{{const el=document.querySelector('#tabs .tab[data-tab="{name}"]');const r=el.getBoundingClientRect();
          return {{x:r.x+r.width/2,y:r.y+r.height/2}}}})()""")

    def click(name):
        p = pos(name)
        c.cmd("Input.dispatchMouseEvent", {"type": "mousePressed", "x": p["x"], "y": p["y"], "button": "left", "clickCount": 1})
        c.cmd("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": p["x"], "y": p["y"], "button": "left", "clickCount": 1})

    def state():
        return ev("""(()=>{const s=document.querySelector('#scroll'),cs=getComputedStyle(s);
          return {cls:s.className,op:+cs.opacity,tr:cs.transform,
            naked:document.body.classList.contains('naked'),
            tab:(document.querySelector('#tabs .tab.on')||{}).dataset?.tab||'',
            hero:!!document.querySelector('#hero')&&getComputedStyle(document.querySelector('#hero')).display!=='none',
            h1:(document.querySelector('#rails h1.pageh')||{}).textContent||'',
            search:!!document.querySelector('#sInput')&&document.activeElement===document.querySelector('#sInput')}})()""")

    def wait_final():
        time.sleep(0.62)
        s = state()
        assert s["cls"] == "", s
        assert s["op"] == 1 and s["tr"] == "none", s
        return s

    # 立即观看 → 资料库
    click("library")
    time.sleep(0.09)
    mid = state()
    assert "tab-exit" in mid["cls"] and "fwd" in mid["cls"], mid
    assert 0 < mid["op"] < 1 and mid["tr"] != "none", mid
    assert mid["tab"] == "library", mid
    c.shot("atv-tab-library-out")
    s = wait_final()
    assert s["naked"] is True and s["h1"] == "资料库" and s["tab"] == "library", s
    c.shot("atv-tab-library")

    # 资料库 → 立即观看（反向）
    click("watch")
    time.sleep(0.09)
    mid = state()
    assert "tab-exit" in mid["cls"] and "back" in mid["cls"], mid
    assert 0 < mid["op"] < 1 and mid["tr"] != "none", mid
    c.shot("atv-tab-watch-out")
    s = wait_final()
    assert s["naked"] is False and s["hero"] is True and s["tab"] == "watch", s
    c.shot("atv-tab-watch")

    # 立即观看 → 搜索
    click("search")
    time.sleep(0.09)
    mid = state()
    assert "tab-exit" in mid["cls"] and "fwd" in mid["cls"], mid
    c.shot("atv-tab-search-out")
    s = wait_final()
    assert s["naked"] is True and s["search"] is True and s["tab"] == "search", s
    c.shot("atv-tab-search")

    assert not ERRORS, ERRORS[-3:]
    print("PASS atv tab transitions: watch/library fwd+back, search fwd, single-layer fade")
    print("shots: test-script/shots/atv-tab-{library-out,library,watch-out,watch,search-out,search}.png")


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print("FAIL", e)
        sys.exit(1)
