#!/usr/bin/env python3
"""Apple TV 详情 / 播放器进出动画回归（CDP）。

默认连 9333 上的独立无头 Edge：
  msedge --headless=new --disable-gpu --remote-debugging-port=9333 --user-data-dir=%TEMP%\atv-transition-test about:blank
也可用 CDP_PORT 指向已有调试口。

断言：
1. 打开电影详情：opacity 0→1、translateX 2.6%→0，约 340ms；关闭时反向滑出，结束后 visibility:hidden；
2. 从详情点播放：播放器 opacity 0→1；关闭时 1→0 后 visibility:hidden，期间详情垫底；
3. 隐藏层 pointer-events:none，不挡货架点击；播放器隐藏时 Ken Burns 暂停；
4. 无未捕获异常。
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

    ready = None
    for _ in range(70):
        time.sleep(0.25)
        try:
            ready = c.ev("!!window.ATV && ATV.items().length > 100 && !document.getElementById('splash')")
            if ready:
                break
        except Exception:
            pass
    assert ready, "Apple TV 首页未就绪"

    # 顶栏整体下移：1920×1080 下 #nav 内容盒增加 1.4vh（15.12px）上内边距
    nav = c.ev("""(()=>{const n=document.getElementById('nav'),b=n.querySelector('.brand'),
      h=document.getElementById('navHome');return {
        pad:getComputedStyle(n).paddingTop,
        brand:Math.round(b.getBoundingClientRect().y),
        home:Math.round(h.getBoundingClientRect().y)}})()""")
    assert nav["pad"] == "15.12px", nav
    assert nav["brand"] >= 30 and nav["home"] >= 24, nav
    c.shot("atv-nav-down")

    def ev(expr):
        return c.ev(expr)

    def snap_detail():
        return ev("""(()=>{const d=document.getElementById('detail'),s=getComputedStyle(d);return {
          on:d.classList.contains('on'),op:+s.opacity,tr:s.transform,vis:s.visibility,pe:s.pointerEvents
        }})()""")

    def snap_player():
        return ev("""(()=>{const p=document.getElementById('player'),s=getComputedStyle(p);return {
          on:p.classList.contains('on'),op:+s.opacity,tr:s.transform,vis:s.visibility,pe:s.pointerEvents,
          body:document.body.classList.contains('player-open'),
          mockPlay:getComputedStyle(document.querySelector('#player .mock .frame')).animationPlayState
        }})()""")

    # 详情进入：结果异步，动画从 class 加上开始；用页面内 rAF 对齐首帧
    detail_open = ev("""
      (async function(){
        const d=document.getElementById('detail'), out=[], t0=performance.now();
        ATV.detail('91572');
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        const s1=getComputedStyle(d);
        out.push({t:Math.round(performance.now()-t0),op:+s1.opacity,tr:s1.transform,vis:s1.visibility});
        await new Promise(r=>setTimeout(r,150));
        const s2=getComputedStyle(d);
        out.push({t:Math.round(performance.now()-t0),op:+s2.opacity,tr:s2.transform,vis:s2.visibility});
        await new Promise(r=>setTimeout(r,350));
        const s3=getComputedStyle(d);
        out.push({t:Math.round(performance.now()-t0),op:+s3.opacity,tr:s3.transform,vis:s3.visibility});
        return out;
      })()
    """)
    assert detail_open[0]["op"] < 0.1, detail_open
    assert detail_open[0]["tr"] != "none", detail_open
    assert detail_open[0]["vis"] == "visible", detail_open
    assert 0.05 < detail_open[1]["op"] < 0.99, detail_open
    assert detail_open[2]["op"] > 0.99 and detail_open[2]["tr"] == "none", detail_open
    assert snap_detail()["pe"] == "auto", snap_detail()
    c.shot("atv-detail-open")

    # 返回键按 Apple Music #backBtn 标准：1920×1080 下 88×60 玻璃胶囊 +
    # 34px U 形回转箭头，位置 (1738,52)，不是原来的 50px X 圆钮。
    back = ev("""(()=>{const b=document.querySelector('[data-d="close"]'),r=b.getBoundingClientRect(),
      s=getComputedStyle(b),svg=b.querySelector('svg');return {
        x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),
        radius:s.borderRadius,bg:s.backgroundColor,paths:b.querySelectorAll('path').length,
        svg:Math.round(svg.getBoundingClientRect().width),
        d:svg.querySelector('path').getAttribute('d')}})()""")
    assert (back["x"], back["y"], back["w"], back["h"]) == (1738, 52, 88, 60), back
    assert back["radius"] == "30px" and back["paths"] == 2 and back["svg"] == 34, back
    assert back["bg"] == "rgba(255, 255, 255, 0.11)", back
    assert back["d"].startswith("M3.5 6.5H14.5"), back
    c.shot("atv-back-music-style")

    c.cmd("Input.dispatchMouseEvent", {
        "type": "mouseMoved",
        "x": back["x"] + back["w"] / 2,
        "y": back["y"] + back["h"] / 2,
    })
    time.sleep(0.4)
    hover = ev("""(()=>{const s=getComputedStyle(document.querySelector('[data-d="close"]'));return {
      bg:s.backgroundColor,color:s.color,tr:s.transform}})()""")
    assert hover["bg"] == "rgb(255, 255, 255)" and hover["color"] == "rgb(23, 23, 26)", hover

    # 详情关闭：反向滑出，visibility 延迟到动画结束
    detail_close = ev("""
      (async function(){
        const d=document.getElementById('detail'), out=[], t0=performance.now();
        document.querySelector('[data-d="close"]').click();
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        const s1=getComputedStyle(d);
        out.push({t:Math.round(performance.now()-t0),op:+s1.opacity,tr:s1.transform,vis:s1.visibility,pe:s1.pointerEvents});
        await new Promise(r=>setTimeout(r,150));
        const s2=getComputedStyle(d);
        out.push({t:Math.round(performance.now()-t0),op:+s2.opacity,tr:s2.transform,vis:s2.visibility});
        await new Promise(r=>setTimeout(r,350));
        const s3=getComputedStyle(d);
        out.push({t:Math.round(performance.now()-t0),op:+s3.opacity,tr:s3.transform,vis:s3.visibility,pe:s3.pointerEvents});
        return out;
      })()
    """)
    assert detail_close[0]["op"] > 0.7 and detail_close[0]["vis"] == "visible", detail_close
    assert 0.01 < detail_close[1]["op"] < 0.8, detail_close
    assert detail_close[2]["op"] < 0.01 and detail_close[2]["vis"] == "hidden", detail_close
    assert detail_close[2]["pe"] == "none", detail_close
    c.shot("atv-detail-closed")

    # 播放器进入：详情垫底，播放器淡入
    ev("ATV.detail('91572');1")
    time.sleep(0.5)
    player_open = ev("""
      (async function(){
        const p=document.getElementById('player'), out=[], t0=performance.now();
        const d=document.getElementById('detail');
        ATV.play({id:'91572',title:'肖申克的救赎',duration:100});
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        const s1=getComputedStyle(p);
        out.push({t:Math.round(performance.now()-t0),op:+s1.opacity,tr:s1.transform,vis:s1.visibility,pe:s1.pointerEvents,dop:+getComputedStyle(d).opacity});
        await new Promise(r=>setTimeout(r,150));
        const s2=getComputedStyle(p);
        out.push({t:Math.round(performance.now()-t0),op:+s2.opacity,tr:s2.transform,vis:s2.visibility,dop:+getComputedStyle(d).opacity});
        await new Promise(r=>setTimeout(r,350));
        const s3=getComputedStyle(p);
        out.push({t:Math.round(performance.now()-t0),op:+s3.opacity,tr:s3.transform,vis:s3.visibility,dop:+getComputedStyle(d).opacity});
        return out;
      })()
    """)
    assert player_open[0]["op"] < 0.1 and player_open[0]["vis"] == "visible", player_open
    assert player_open[0]["tr"] != "none", player_open
    assert 0.05 < player_open[1]["op"] < 0.99, player_open
    assert player_open[2]["op"] > 0.99 and player_open[2]["tr"] == "none", player_open
    assert player_open[2]["dop"] < 0.5, player_open
    assert snap_player()["body"] is True, snap_player()
    assert snap_player()["pe"] == "auto", snap_player()
    c.shot("atv-player-open")

    # 播放器关闭：淡出后隐藏，详情仍在下面
    player_close = ev("""
      (async function(){
        const p=document.getElementById('player'), out=[], t0=performance.now();
        const d=document.getElementById('detail');
        ATV.close();
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        const s1=getComputedStyle(p);
        out.push({t:Math.round(performance.now()-t0),op:+s1.opacity,tr:s1.transform,vis:s1.visibility,pe:s1.pointerEvents,dop:+getComputedStyle(d).opacity});
        await new Promise(r=>setTimeout(r,150));
        const s2=getComputedStyle(p);
        out.push({t:Math.round(performance.now()-t0),op:+s2.opacity,tr:s2.transform,vis:s2.visibility,dop:+getComputedStyle(d).opacity});
        await new Promise(r=>setTimeout(r,350));
        const s3=getComputedStyle(p);
        out.push({t:Math.round(performance.now()-t0),op:+s3.opacity,tr:s3.transform,vis:s3.visibility,pe:s3.pointerEvents,dop:+getComputedStyle(d).opacity});
        return {rows:out, detailOn:document.getElementById('detail').classList.contains('on'), body:document.body.classList.contains('player-open')};
      })()
    """)
    rows = player_close["rows"]
    assert rows[0]["op"] > 0.7 and rows[0]["vis"] == "visible", player_close
    assert rows[0]["dop"] < 0.5, player_close
    assert 0.01 < rows[1]["op"] < 0.8, player_close
    assert 0.5 < rows[1]["dop"] < 0.99, player_close
    assert rows[2]["op"] < 0.01 and rows[2]["vis"] == "hidden", player_close
    assert rows[2]["dop"] > 0.99 and rows[2]["tr"] != "none", player_close
    assert rows[2]["pe"] == "none", player_close
    assert player_close["body"] is False, player_close
    assert player_close["detailOn"] is True, player_close
    assert snap_player()["mockPlay"] == "paused", snap_player()
    c.shot("atv-player-closed")

    print("PASS atv transitions: detail push/pop, player fade in/out, hidden layer non-blocking")
    print("shots: test-script/shots/atv-{detail,player}-{open,closed}.png")


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print("FAIL", e)
        sys.exit(1)
