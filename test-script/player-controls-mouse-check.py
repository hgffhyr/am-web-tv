import os, time, json
os.environ.setdefault("CDP_PORT", "9222")
os.environ.setdefault("APP_BASE", "http://127.0.0.1:8787")
from e2e_cdp import CDP, BASE
c = CDP(); c.cmd("Page.bringToFront")
FD = "document.querySelector('#appHost iframe').contentDocument"
def ev(js): return c.ev(js)
def ctrl():
    return ev("(function(){var d=" + FD + ";var p=d.getElementById('player');var b=d.querySelector('#p-ctrl');var s=getComputedStyle(b);return JSON.stringify({player:p.className,op:s.opacity,pe:s.pointerEvents})})()")
c.goto(BASE + "/?controlsmouse=1", 6); c.cmd("Page.bringToFront")
ev("backHome()"); time.sleep(0.7); ev("openMusic()"); time.sleep(2.8)
ev("(function(){var d=" + FD + ";var a=[...d.querySelectorAll('#inner .card')];var x=a.find(function(n){return (n.innerText||'').indexOf('考公进步曲')>=0});if(x)x.click();return 1})()")
time.sleep(2.0)
ev("(function(){var d=" + FD + ";var t=d.querySelector('#d-tracks .tr');if(t)t.click();return 1})()")
time.sleep(4.5)
s0 = ctrl(); print("idle:", s0)
assert "collapsed" in s0 and '"op":"0"' in s0, "controls should be collapsed after idle"
# 鼠标移到原控制区下方空白处（用户红框位置），不应再要求精准命中按钮
c.cmd("Input.dispatchMouseEvent", {"type":"mouseMoved","x":520,"y":810}); time.sleep(0.6)
s1 = ctrl(); print("after mouse move:", s1)
assert "collapsed" not in s1.split(), "player should leave collapsed state on mouse move"
assert '"op":"1"' in s1 and '"pe":"auto"' in s1, "controls should be visible and interactive"
print("screenshot:", c.shot("player-controls-after-mouse"))
