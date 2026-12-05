#!/usr/bin/env python3
"""搜索结果 / 返回主页的内容区过渡回归。

断言：
1. 点「搜索」后，旧主页先留在 .content-ghost，#inner 从 0 淡入；
2. 点右上角 U 形返回后，旧结果先留在 .content-ghost，主页重新淡入；
3. 动画结束后残影必须移除，不能挡焦点/点击。
"""
import os
import time
import sys

os.environ.setdefault("CDP_PORT", "9222")
from e2e_cdp import CDP  # noqa: E402


def main():
    c = CDP()
    c.cmd("Page.bringToFront")
    c.goto("http://127.0.0.1:8787/", 2.0)
    c.ev("openMusic();1")
    time.sleep(1.0)
    # 主页 iframe 可能驻留旧版本；测试前强制重载音乐页
    c.ev("document.getElementById('appFrame').contentWindow.location.reload();1")
    time.sleep(2.0)

    def rv(expr):
        out = c.cmd("Runtime.evaluate", {
            "expression": "(function(){var d=document.getElementById('appFrame').contentDocument;" + expr + "})()",
            "returnByValue": True,
        })
        return out.get("result", {}).get("result", {}).get("value")

    # 资源由服务端注入内容 hash；只确认 app.js / style.css 已加载
    ver = rv("return {js:!!d.querySelector('script[src*=\"/app.js?v=\"]'),css:!!d.querySelector('link[href*=\"/style.css?v=\"]')};")
    assert ver["js"] and ver["css"], ver

    # 打开搜索并执行
    rv("d.querySelector('#tabs .tab[data-tab=\\\"2\\\"]').click();d.getElementById('q').value='李荣浩';d.getElementById('qgo').click();return 1;")
    state = None
    for _ in range(100):
        state = rv("return {stack:!!d.querySelector('#inner .stack'),op:+getComputedStyle(d.getElementById('inner')).opacity,ghost:!!d.querySelector('#scroller .content-ghost')};")
        if state and state["stack"]:
            break
        time.sleep(0.02)
    assert state and state["stack"], state
    assert state["ghost"] is True, state
    assert state["op"] < 0.05, state
    time.sleep(0.10)
    mid = rv("return {op:+getComputedStyle(d.getElementById('inner')).opacity,ghost:!!d.querySelector('#scroller .content-ghost')};")
    assert mid["ghost"] is True and 0.05 < mid["op"] < 1, mid
    c.shot("search-transition-in")

    time.sleep(0.45)
    done = rv("return {op:+getComputedStyle(d.getElementById('inner')).opacity,ghost:!!d.querySelector('#scroller .content-ghost'),text:d.getElementById('inner').innerText.slice(0,20)};")
    assert done["ghost"] is False and done["op"] > 0.99, done
    assert "李荣浩" in done["text"], done
    c.shot("search-transition-result")

    # 点右上角 U 形返回
    rv("d.getElementById('tab-home').click();return 1;")
    time.sleep(0.05)
    back = rv("return {op:+getComputedStyle(d.getElementById('inner')).opacity,ghost:!!d.querySelector('#scroller .content-ghost'),text:d.getElementById('inner').innerText.slice(0,20)};")
    assert back["ghost"] is True and back["op"] < 1, back
    c.shot("search-transition-back")

    time.sleep(0.45)
    back_done = rv("return {op:+getComputedStyle(d.getElementById('inner')).opacity,ghost:!!d.querySelector('#scroller .content-ghost'),text:d.getElementById('inner').innerText.slice(0,20),bar:d.getElementById('searchbar').className};")
    assert back_done["ghost"] is False and back_done["op"] > 0.99, back_done
    assert "推荐歌单" in back_done["text"], back_done
    c.shot("search-transition-home")

    print("PASS search transition: in/out crossfade + cleanup")
    print("shots: test-script/shots/search-transition-{in,result,back,home}.png")


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print("FAIL", e)
        sys.exit(1)
