import os, time, json
os.environ.setdefault("CDP_PORT", "9222")
os.environ.setdefault("APP_BASE", "http://127.0.0.1:8787")
from e2e_cdp import CDP, BASE
c = CDP(); c.cmd("Page.bringToFront")
FD = "document.querySelector('#appHost iframe').contentDocument"

def ev(js): return c.ev(js)
def rect(id):
    return json.loads(ev("(function(){var d=" + FD + ";var e=d.getElementById('%s');if(!e)return 'null';var b=e.getBoundingClientRect();return JSON.stringify([Math.round(b.x),Math.round(b.y),Math.round(b.width),Math.round(b.height)])})()" % id))

c.goto(BASE + "/?backpos=1", 6)
c.cmd("Page.bringToFront")
ev("backHome()")
time.sleep(0.8)
ev("openMusic()")
time.sleep(2.8)
h = rect("tab-home")
print("home:", h)
c.shot("backpos-home")
# 进资料库，显示返回键
ev("(function(){var d=" + FD + ";var t=d.querySelector('#tabs .tab[data-tab=\"1\"]');if(t)t.click();return 1})()")
time.sleep(1.2)
b = rect("backBtn")
print("back:", b, "class:", ev(FD + ".getElementById('backBtn').className"))
if h and b:
    print("home center:", h[0] + h[2] / 2, h[1] + h[3] / 2)
    print("back center:", b[0] + b[2] / 2, b[1] + b[3] / 2)
c.shot("backpos-library")
