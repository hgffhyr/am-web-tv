import os, time, json
os.environ.setdefault("CDP_PORT", "9222")
os.environ.setdefault("APP_BASE", "http://127.0.0.1:8787")
from e2e_cdp import CDP, BASE
c = CDP(); c.cmd("Page.bringToFront")
FD = "document.querySelector('#appHost iframe').contentDocument"
def ev(js): return c.ev(js)
def snap():
    return ev("(function(){var d=" + FD + ";var p=d.getElementById('player');var c=d.querySelector('#p-ctrl');var b=d.getElementById('backBtn');var s=getComputedStyle(b);return JSON.stringify({player:p.className,ctrlOp:getComputedStyle(c).opacity,ctrlPe:getComputedStyle(c).pointerEvents,backCls:b.className,backOp:s.opacity,backVis:s.visibility,aria:b.getAttribute('aria-hidden')})})()")
c.goto(BASE + "/?idleback=1", 6); c.cmd("Page.bringToFront")
ev("backHome()"); time.sleep(0.7); ev("openMusic()"); time.sleep(2.8)
ev("(function(){var d=" + FD + ";var a=[...d.querySelectorAll('#inner .card')];var x=a.find(function(n){return (n.innerText||'').indexOf('考公进步曲')>=0});if(x)x.click();return 1})()")
time.sleep(2.0)
ev("(function(){var d=" + FD + ";var t=d.querySelector('#d-tracks .tr');if(t)t.click();return 1})()")
time.sleep(1.0)
print("entered:", snap())
time.sleep(4.0)
s0 = snap(); print("idle:", s0)
assert "collapsed" in s0 and '"backOp":"0"' in s0 and '"backVis":"hidden"' in s0, "back button should hide with controls after idle"
print("hidden shot:", c.shot("player-idle-back-hidden"))
c.cmd("Input.dispatchMouseEvent", {"type":"mouseMoved","x":520,"y":810}); time.sleep(0.6)
s1 = snap(); print("after move:", s1)
assert "collapsed" not in s1.split() and '"backOp":"1"' in s1 and '"backVis":"visible"' in s1, "back button should return with controls"
print("shown shot:", c.shot("player-idle-back-shown"))
# 全屏歌词仍必须常驻
ev(FD + ".getElementById('p-lbtn').click()"); time.sleep(4.0)
s2 = snap(); print("lyrics idle:", s2)
assert '"backOp":"1"' in s2 and '"backVis":"visible"' in s2, "fullscreen lyrics back button should stay visible"
print("lyrics shot:", c.shot("player-idle-back-lyrics"))
