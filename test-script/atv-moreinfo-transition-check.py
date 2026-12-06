#!/usr/bin/env python3
"""Apple TV「更多信息」详情进入 / 返回过渡回归（CDP）。

默认连 9333 上的独立无头 Edge：
  msedge --headless=new --disable-gpu --remote-debugging-port=9333 --user-data-dir=%TEMP%\atv-moreinfo about:blank

断言：
1. 点击 Hero「更多信息」创建 heroDetailIn 动画，首帧在 translateX(100%) 屏幕外；
2. 动画结束详情铺满，底层 #scroll 反向 -1.4% 让位（不交叉淡化，避免文字重影）；
3. 关闭时切换为 heroDetailOut，末帧滑回 translateX(100%)，底层回位。
"""
import os
import re
import sys
import time

os.environ.setdefault("CDP_PORT", "9333")
from e2e_cdp import CDP, ERRORS  # noqa: E402


def tx(transform):
    m = re.search(r"matrix\([^,]+,[^,]+,[^,]+,[^,]+,\s*([-\d.]+)", transform or "")
    return float(m.group(1)) if m else 0.0


def tx_translate(value):
    m = re.search(r"(-?\d+(?:\.\d+)?)%", value or "")
    if m:
        return float(m.group(1)) * 19.2
    m = re.search(r"(-?\d+(?:\.\d+)?)px", value or "")
    return float(m.group(1)) if m else 0.0


def main():
    c = CDP()
    c.cmd("Page.bringToFront")
    c.cmd("Emulation.setDeviceMetricsOverride", {
        "width": 1920, "height": 1080, "deviceScaleFactor": 1, "mobile": False,
    })
    c.cmd("Page.navigate", {"url": "http://127.0.0.1:8787/appletv.html"})
    ready = False
    for _ in range(100):
        time.sleep(0.3)
        try:
            ready = c.ev("!!window.ATV && ATV.items().length > 100 && !document.getElementById('splash')")
            if ready:
                break
        except Exception:
            pass
    assert ready, "Apple TV 目录未就绪"
    time.sleep(0.4)

    def ev(expr):
        return c.ev(expr)

    def state():
        return ev("""(()=>{const d=getComputedStyle(document.getElementById('detail')),
          s=getComputedStyle(document.getElementById('scroll'));
          return {body:document.body.className,op:d.opacity,tr:d.transform,vis:d.visibility,
            anim:d.animationName,dur:d.animationDuration,
            sx:s.translate,so:s.opacity,cls:document.getElementById('detail').className,
            pe:d.pointerEvents,top:document.getElementById('scroll').scrollTop,zone:ATV.state().zone,focus:(document.activeElement&&document.activeElement.dataset.hero)||''}})()""")

    def anim_frames():
        return ev("""(()=>{const d=document.getElementById('detail');
          const a=d.getAnimations(); if(!a.length)return null;
          const k=a[0].effect.getKeyframes();
          return {name:getComputedStyle(d).animationName,n:a.length,
            first:k[0].transform,last:k[k.length-1].transform}})()""")

    # 程序化点击 Hero「更多信息」（避开启动屏覆盖层，专测过渡本身）
    ev("document.querySelector('#hero [data-hero=\"more\"]').click()")
    enter = anim_frames()
    assert enter and int(enter["n"]) >= 1, enter
    assert enter["name"] == "heroDetailIn" and "translateX(100%)" in enter["first"], enter

    time.sleep(0.45)
    opened = state()
    assert set(opened["cls"].split()) == {"on", "hero-slide"} and opened["vis"] == "visible", opened
    assert float(opened["op"]) == 1 and opened["tr"] in ("none", "matrix(1, 0, 0, 1, 0, 0)"), opened
    assert -27.5 < tx_translate(opened["sx"]) < -26.2, opened
    assert float(opened["so"]) == 1, opened
    c.shot("atv-moreinfo-open")

    # 关闭：详情反向整层滑出，底层同步回位
    ev("document.querySelector('#detail .close').click()")
    leave = anim_frames()
    assert leave and int(leave["n"]) >= 1, leave
    assert leave["name"] == "heroDetailOut" and "translateX(100%)" in leave["last"], leave

    time.sleep(0.45)
    closed = state()
    assert "hero-slide" in closed["cls"] and "on" not in closed["cls"].split(), closed
    assert abs(tx(closed["tr"]) - 1920) < 1, closed
    assert abs(tx_translate(closed["sx"])) < 0.5, closed
    assert float(closed["so"]) == 1, closed
    assert closed["pe"] == "none", closed
    assert closed["top"] == 0 and closed["zone"] == "hero", closed
    assert ev("document.querySelector('#hero .btn.f').dataset.hero") == "more"
    c.shot("atv-moreinfo-back")

    assert not ERRORS, ERRORS[-3:]
    print("PASS atv more-info: opaque 100% slide in/out, scroll parallax -1.4%, no crossfade ghost")
    print("shots: test-script/shots/atv-moreinfo-open.png, atv-moreinfo-back.png")


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        print("FAIL", e)
        sys.exit(1)
