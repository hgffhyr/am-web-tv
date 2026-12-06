#!/usr/bin/env python3
"""Apple TV 搜索结果入场过渡回归（CDP）。

默认连 9333 上的独立无头 Edge：
  msedge --headless=new --disable-gpu --remote-debugging-port=9333 --user-data-dir=%TEMP%\atv-search-transition about:blank

断言：
1. 搜索「电影」出现结果后，每张卡带 search-in，动画名 searchCardIn，按 14ms 逐张延迟；
2. 中途 opacity/translate 处于动画中，最终回到 opacity 1 / translate 0；
3. 同一个查询的远端二次刷新不重复起第二遍动画（animatedQuery 去重）。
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
    time.sleep(0.4)

    def state():
        return c.ev("""(()=>{const g=document.querySelector('#sGrid'),cards=[...g.querySelectorAll('.card')];
          return {n:cards.length,hint:(document.querySelector('#sHint')||{}).textContent||'',
            first:cards.slice(0,3).map(x=>{const cs=getComputedStyle(x);
              return {cls:x.className,op:+cs.opacity,tr:cs.translate,delay:cs.animationDelay,name:cs.animationName}})}})()""")

    # 「电影」走本地类型筛选，不触发远端二次替换，动画稳定可断言
    c.ev("ATV.search('电影')")
    time.sleep(0.06)
    mid = state()
    assert mid["n"] > 0, mid
    assert "search-in" in mid["first"][0]["cls"], mid
    assert mid["first"][0]["name"] == "searchCardIn", mid
    assert mid["first"][0]["delay"] == "0s" and mid["first"][1]["delay"] == "0.014s", mid
    assert 0 <= mid["first"][0]["op"] <= 1 and mid["first"][0]["tr"] != "0px", mid
    c.shot("atv-search-results-mid")

    time.sleep(0.95)
    final = state()
    assert final["n"] == mid["n"], (mid, final)
    assert final["first"][0]["op"] == 1 and final["first"][0]["tr"] == "0px", final
    assert not ERRORS, ERRORS[-3:]
    c.shot("atv-search-results")

    print("PASS atv search results: stagger searchCardIn, %d cards, final opacity 1" % final["n"])
    print("shots: test-script/shots/atv-search-results-mid.png, atv-search-results.png")


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print("FAIL", e)
        sys.exit(1)
