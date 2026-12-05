import os, time, json
os.environ.setdefault("CDP_PORT", "9222")
os.environ.setdefault("APP_BASE", "http://127.0.0.1:8787")
from e2e_cdp import CDP
c = CDP(); c.cmd("Page.bringToFront")
FD = "document.querySelector('#appHost iframe').contentDocument"
def ev(js): return c.ev(js)
print("before:", ev(FD + ".getElementById('player').className"), ev(FD + ".getElementById('p-lyrics').className"))
# 确保回播放页并打开全屏歌词
ev("(function(){var d=" + FD + ";var b=d.getElementById('p-lbtn');if(b)b.click();return 1})()")
time.sleep(1.0)
print("after:", ev(FD + ".getElementById('player').className"), ev(FD + ".getElementById('p-lyrics').className"))
print("rect:", ev("(function(){var d=" + FD + ";var e=d.getElementById('p-lyrics');var r=e.getBoundingClientRect();return JSON.stringify([r.x,r.y,r.width,r.height])})()"))
print("leftOp:", ev("(function(){var d=" + FD + ";return getComputedStyle(d.querySelector('#player .left')).opacity})()"))
print("tr:", ev(FD + ".getElementById('p-lyrics-inner').style.transform"))
c.shot("lyric-fullscreen-clean")
# 滚轮
ev("(function(){var d=" + FD + ";var l=d.getElementById('p-lyrics');l.dispatchEvent(new WheelEvent('wheel',{deltaY:260,deltaMode:0,bubbles:true,cancelable:true}));return 1})()")
time.sleep(0.7)
print("down:", ev(FD + ".getElementById('p-lyrics-inner').style.transform"))
c.shot("lyric-fullscreen-wheel-down")
ev("(function(){var d=" + FD + ";var l=d.getElementById('p-lyrics');l.dispatchEvent(new WheelEvent('wheel',{deltaY:-520,deltaMode:0,bubbles:true,cancelable:true}));return 1})()")
time.sleep(0.7)
print("up:", ev(FD + ".getElementById('p-lyrics-inner').style.transform"))
c.shot("lyric-fullscreen-wheel-up")
