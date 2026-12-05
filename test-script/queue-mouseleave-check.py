import os, time, json
os.environ.setdefault("CDP_PORT", "9222")
os.environ.setdefault("APP_BASE", "http://127.0.0.1:8787")
from e2e_cdp import CDP, BASE
c = CDP(); c.cmd("Page.bringToFront")
FD = "document.querySelector('#appHost iframe').contentDocument"
def ev(js): return c.ev(js)
c.goto(BASE + "/?queuecheck=1", 6); c.cmd("Page.bringToFront")
ev("backHome()"); time.sleep(0.7); ev("openMusic()"); time.sleep(2.8)
ev("(function(){var d=" + FD + ";var a=[...d.querySelectorAll('#inner .card')];var x=a.find(function(n){return (n.innerText||'').indexOf('考公进步曲')>=0});if(x)x.click();return 1})()")
time.sleep(2.0)
ev("(function(){var d=" + FD + ";var t=d.querySelector('#d-tracks .tr');if(t)t.click();return 1})()")
time.sleep(1.8)
q = json.loads(ev("(function(){var d=" + FD + ";var e=d.getElementById('p-queue');var b=e.getBoundingClientRect();return JSON.stringify([Math.round(b.x+b.width/2),Math.round(b.y+b.height/2)])})()"))
c.cmd("Input.dispatchMouseEvent", {"type":"mouseMoved","x":q[0],"y":q[1]}); time.sleep(0.1)
c.cmd("Input.dispatchMouseEvent", {"type":"mousePressed","x":q[0],"y":q[1],"button":"left","clickCount":1})
c.cmd("Input.dispatchMouseEvent", {"type":"mouseReleased","x":q[0],"y":q[1],"button":"left","clickCount":1})
time.sleep(0.06)
c.cmd("Input.dispatchMouseEvent", {"type":"mouseMoved","x":100,"y":900})
time.sleep(1.0)
qc = ev(FD + ".getElementById('queue').className")
print("queue class:", qc)
assert "on" in qc.split(), "queue should stay open after pointer leaves"
assert "out" not in qc.split(), "queue should not be closing"
print("screenshot:", c.shot("queue-mouseleave-open"))
