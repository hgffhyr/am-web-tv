#!/usr/bin/env python3
"""搜索结果 / 返回主页的内容区 push-pop 回归。

断言：
1. 点「搜索」后，旧主页作为 .content-ghost 快速退场；#inner 延迟 60ms，
   从右侧 2.6% 处推进来，动画名为 contentInFwd；
2. 点右上角 U 形返回后，旧搜索页向右退出；主页从左侧 -2.6% 推进来，
   动画名为 contentInBack，返回键/房子图标走 handoff；
3. 旧层 60ms 后必须退干净，不能和新列表同时可见；
4. 动画结束后残影和 swap 类都移除，不能挡焦点/点击。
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

    def rv_async(expr):
        out = c.cmd("Runtime.evaluate", {
            "expression": "(async function(){var d=document.getElementById('appFrame').contentDocument;" + expr + "})()",
            "awaitPromise": True,
            "returnByValue": True,
        })
        return out.get("result", {}).get("result", {}).get("value")

    ver = rv("return {js:!!d.querySelector('script[src*=\"/app.js?v=\"]'),css:!!d.querySelector('link[href*=\"/style.css?v=\"]')};")
    assert ver["js"] and ver["css"], ver

    # 打开搜索并执行；结果进 DOM 后的下一帧取快照，保证动画刚开始
    start = rv_async("""
      d.querySelector('#tabs .tab[data-tab="2"]').click();
      await new Promise(function(res){ requestAnimationFrame(function(){ requestAnimationFrame(res); }); });
      var openHandoff=d.getElementById('tab-home').className;
      d.getElementById('q').value='李荣浩';
      d.getElementById('qgo').click();
      await new Promise(function(res){
        function poll(){
          if (d.querySelector('#inner .stack')) return res();
          requestAnimationFrame(poll);
        }
        requestAnimationFrame(poll);
      });
      await new Promise(function(res){ requestAnimationFrame(function(){ requestAnimationFrame(res); }); });
      var i=d.getElementById('inner'), g=d.querySelector('#scroller .content-ghost');
      return {
        cls:i.className,
        anim:getComputedStyle(i).animationName,
        op:+getComputedStyle(i).opacity,
        tr:getComputedStyle(i).translate,
        ghost:!!g,
        ghostAnim:g?getComputedStyle(g).animationName:null,
        ghostOp:g?+getComputedStyle(g).opacity:null,
        openHandoff:openHandoff
      };
    """)
    assert start["ghost"] is True, start
    assert start["ghostAnim"] == "contentOutFwd", start
    assert start["anim"] == "contentInFwd", start
    assert start["op"] < 0.08, start
    assert start["tr"] != "none" and not start["tr"].startswith("-"), start
    assert "handoff" in start["openHandoff"], start
    c.shot("search-transition-in")

    # 60ms 后旧层已经退干净，新层开始推进；不许再出现两张列表同时可见
    mid = rv_async("""
      await new Promise(function(res){ setTimeout(res, 120); });
      var i=d.getElementById('inner'), g=d.querySelector('#scroller .content-ghost');
      return {op:+getComputedStyle(i).opacity,tr:getComputedStyle(i).translate,
              ghost:!!g,ghostOp:g?+getComputedStyle(g).opacity:null};
    """)
    assert mid["op"] > 0.08, mid
    if mid["ghost"]:
        assert mid["ghostOp"] < 0.03, mid
    c.shot("search-transition-result")
    time.sleep(0.55)

    done = rv("return {op:+getComputedStyle(d.getElementById('inner')).opacity,ghost:!!d.querySelector('#scroller .content-ghost'),cls:d.getElementById('inner').className,text:d.getElementById('inner').innerText.slice(0,20),handoff:d.getElementById('tab-home').className};")
    assert done["ghost"] is False and done["op"] > 0.99, done
    assert not any(x in done["cls"] for x in ("swap-in-fwd", "swap-in-back")), done
    assert "李荣浩" in done["text"], done

    # 点右上角 U 形返回：旧结果向右退出，主页从左侧推进
    back = rv_async("""
      d.getElementById('tab-home').click();
      await new Promise(function(res){ requestAnimationFrame(function(){ requestAnimationFrame(res); }); });
      var i=d.getElementById('inner'), g=d.querySelector('#scroller .content-ghost');
      return {cls:i.className,anim:getComputedStyle(i).animationName,
              op:+getComputedStyle(i).opacity,tr:getComputedStyle(i).translate,
              ghost:!!g,ghostAnim:g?getComputedStyle(g).animationName:null,
              handoff:d.getElementById('tab-home').className};
    """)
    assert back["ghost"] is True, back
    assert back["ghostAnim"] == "contentOutBack", back
    assert back["anim"] == "contentInBack", back
    assert back["op"] < 0.08, back
    assert back["tr"].startswith("-"), back
    assert "handoff" in back["handoff"], back
    c.shot("search-transition-back")

    back_mid = rv_async("""
      await new Promise(function(res){ setTimeout(res, 120); });
      var i=d.getElementById('inner'), g=d.querySelector('#scroller .content-ghost');
      return {op:+getComputedStyle(i).opacity,ghost:!!g,ghostOp:g?+getComputedStyle(g).opacity:null};
    """)
    assert back_mid["op"] > 0.08, back_mid
    if back_mid["ghost"]:
        assert back_mid["ghostOp"] < 0.03, back_mid

    time.sleep(0.4)
    back_done = rv("return {op:+getComputedStyle(d.getElementById('inner')).opacity,ghost:!!d.querySelector('#scroller .content-ghost'),text:d.getElementById('inner').innerText.slice(0,20),bar:d.getElementById('searchbar').className,back:d.getElementById('tab-home').classList.contains('is-back'),handoff:d.getElementById('tab-home').className};")
    assert back_done["ghost"] is False and back_done["op"] > 0.99, back_done
    assert "推荐歌单" in back_done["text"], back_done
    assert back_done["back"] is False, back_done
    assert "handoff" not in back_done["handoff"], back_done
    c.shot("search-transition-home")

    print("PASS search transition: push in / pop back, no overlap, cleanup")
    print("shots: test-script/shots/search-transition-{in,result,back,home}.png")


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print("FAIL", e)
        sys.exit(1)
