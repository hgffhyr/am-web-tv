import os, time, json
os.environ.setdefault("CDP_PORT", "9222")
os.environ.setdefault("APP_BASE", "http://127.0.0.1:8787")
from e2e_cdp import CDP, BASE
c = CDP(); c.cmd("Page.bringToFront")
FD = "document.querySelector('#appHost iframe').contentDocument"
def ev(js): return c.ev(js)
def state():
    return ev("(function(){var d=" + FD + ";var b=d.getElementById('backBtn');var s=getComputedStyle(b);return JSON.stringify({cls:b.className,op:s.opacity,vis:s.visibility,pe:s.pointerEvents,aria:b.getAttribute('aria-hidden')})})()")
c.goto(BASE + "/?lyricsbackcheck=1", 6); c.cmd("Page.bringToFront")
ev("backHome()"); time.sleep(0.7); ev("openMusic()"); time.sleep(2.8)
ev("(function(){var d=" + FD + ";var a=[...d.querySelectorAll('#inner .card')];var x=a.find(function(n){return (n.innerText||'').indexOf('考公进步曲')>=0});if(x)x.click();return 1})()")
time.sleep(2.0)
ev("(function(){var d=" + FD + ";var t=d.querySelector('#d-tracks .tr');if(t)t.click();return 1})()")
time.sleep(1.8)
ev(FD + ".getElementById('p-lbtn').click()")
time.sleep(0.5)
c.cmd("Input.dispatchMouseEvent", {"type":"mouseMoved","x":960,"y":540}); time.sleep(3.0)
s = state(); print("fullscreen after 3s away:", s)
assert '"op":"1"' in s and '"vis":"visible"' in s, "back button should be visible in fullscreen lyrics"
c.shot("lyrics-back-persistent")
# 模拟最坏情况：即使 .on 被误摘，全屏歌词里也必须可见
ev("(function(){var d=" + FD + ";var b=d.getElementById('backBtn');b.classList.remove('on');b.setAttribute('aria-hidden','true');return 1})()")
time.sleep(0.5)
s2 = state(); print("fullscreen with .on removed:", s2)
assert '"op":"1"' in s2 and '"vis":"visible"' in s2, "fullscreen CSS should keep back button visible"
c.shot("lyrics-back-persistent-classless")
# 点它应退回普通播放页；证明不是只画了个不可点的壳
ev(FD + ".getElementById('backBtn').click()")
time.sleep(0.8)
lyr = ev(FD + ".getElementById('p-lyrics').className")
print("lyrics after back click:", lyr)
assert "fullscreen" not in lyr.split(), "back button should close fullscreen lyrics"
