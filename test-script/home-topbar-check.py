import os, time, json
os.environ.setdefault("CDP_PORT", "9342")
os.environ.setdefault("APP_BASE", "http://127.0.0.1:8787")
from e2e_cdp import CDP, BASE

c = CDP()
c.goto(BASE + "/?topbar=1", 5)
c.cmd("Emulation.setDeviceMetricsOverride", {"width": 1920, "height": 1080, "deviceScaleFactor": 1, "mobile": False})
time.sleep(1)

hero = c.ev("getComputedStyle(document.getElementById('hero')).display")
print("hero display:", hero)

tile = c.ev("""(function(){var t=document.querySelector('.tile');if(!t)return '';var b=t.getBoundingClientRect();return JSON.stringify({x:b.x+b.width/2,y:b.y+b.height/2})})()""")
if tile:
    p = json.loads(tile)
    c.cmd("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": p["x"], "y": p["y"]})
    time.sleep(0.35)
print("hero after hover:", c.ev("getComputedStyle(document.getElementById('hero')).display"))

geo = c.ev("""(function(){
  function y(sel){var e=document.querySelector(sel);return e?+e.getBoundingClientRect().y.toFixed(1):null}
  return JSON.stringify({clock:y('#clock'),weather:y('#weather'),status:y('#status'),time:y('#time')})
})()""")
print("top:", geo)
time.sleep(0.3)
c.shot("home-topbar-clean")
