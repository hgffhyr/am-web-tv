import os, time, json
os.environ.setdefault("CDP_PORT", "9222")
os.environ.setdefault("APP_BASE", "http://127.0.0.1:8787")
from e2e_cdp import CDP, BASE
c = CDP(); c.cmd("Page.bringToFront")
FD = "document.querySelector('#appHost iframe').contentDocument"
def ev(js): return c.ev(js)
c.goto(BASE + "/?shelfnavcheck=1", 6); c.cmd("Page.bringToFront")
ev("backHome()"); time.sleep(0.7); ev("openMusic()"); time.sleep(3.0)
data = json.loads(ev("(function(){var d=" + FD + ";var n=d.querySelector('.shelf-nav');var h=d.querySelector('.shelf-head');var hint=d.getElementById('hint');function r(e){var b=e.getBoundingClientRect();return [Math.round(b.x),Math.round(b.y),Math.round(b.width),Math.round(b.height)]}return JSON.stringify({nav:r(n),head:r(h),hint:r(hint)})})()"))
print(data)
nav, head, hint = data["nav"], data["head"], data["hint"]
# 胶囊右边缘和内容行右边线（head 右边再减 96 的 gutter）对齐
assert abs((nav[0] + nav[2]) - (head[0] + head[2] - 96)) <= 2, "shelf nav should align to the 96px content gutter"
# 底部提示不能压在胶囊上
assert hint[0] + hint[2] <= nav[0] - 20, "hint should clear the shelf nav"
print("screenshot:", c.shot("shelf-nav-final"))
