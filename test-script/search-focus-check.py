import os, time, json
os.environ.setdefault("CDP_PORT", "9222")
os.environ.setdefault("APP_BASE", "http://127.0.0.1:8787")
from e2e_cdp import CDP, BASE
c = CDP(); c.cmd("Page.bringToFront")
FD = "document.querySelector('#appHost iframe').contentDocument"
def ev(js): return c.ev(js)
def info():
    return json.loads(ev("(function(){var d=" + FD + ";var h=d.getElementById('tab-home'),b=d.getElementById('backBtn');function r(e){var x=e.getBoundingClientRect();return [Math.round(x.x),Math.round(x.y),Math.round(x.width),Math.round(x.height)]}return JSON.stringify({home:r(h),hcls:h.className,back:r(b),bcls:b.className,hicon:h.innerHTML.indexOf('M3.5 6.5')>=0?'back':'home',focus:(function(){var f=d.querySelector('#inner .trow.focus');return f?f.dataset.col:'none'})()})})()"))

c.goto(BASE + "/?searchfix=1", 6)
c.cmd("Page.bringToFront")
ev("backHome()"); time.sleep(0.7); ev("openMusic()"); time.sleep(2.6)
print("home state:", info())
# 点搜索 tab
ev("(function(){var d=" + FD + ";var t=d.querySelector('#tabs .tab[data-tab=\"2\"]');if(t)t.click();return 1})()")
time.sleep(0.5)
print("search bar state:", info())
# 搜索李荣浩
ev("(function(){var d=" + FD + ";var q=d.getElementById('q');q.value='李荣浩';q.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));return 1})()")
time.sleep(3)
print("results state:", info(), "rows:", ev(FD + ".querySelectorAll('#inner .trow').length"))
# 真实鼠标移到第 6 行（index 5）
p = json.loads(ev("(function(){var d=" + FD + ";var a=d.querySelectorAll('#inner .trow');var e=a[5];var b=e.getBoundingClientRect();return JSON.stringify([Math.round(b.x+b.width/2),Math.round(b.y+b.height/2)])})()"))
print("move to", p)
c.cmd("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": p[0], "y": p[1]})
time.sleep(0.6)
print("after hover row6:", info())
p2 = json.loads(ev("(function(){var d=" + FD + ";var a=d.querySelectorAll('#inner .trow');var e=a[8];var b=e.getBoundingClientRect();return JSON.stringify([Math.round(b.x+b.width/2),Math.round(b.y+b.height/2)])})()"))
c.cmd("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": p2[0], "y": p2[1]})
time.sleep(0.6)
print("after hover row9:", info())
c.shot("search-focus-hover")
# 点右上角 home 槽位（现在是 back），应收搜索
ev("(function(){var d=" + FD + ";d.getElementById('tab-home').click();return 1})()")
time.sleep(0.7)
print("after back:", info())
print("searchbar:", ev(FD + ".getElementById('searchbar').className"))
c.shot("search-back-home")
