import os, time
os.environ.setdefault("CDP_PORT", "9222")
os.environ.setdefault("APP_BASE", "http://127.0.0.1:8787")
from e2e_cdp import CDP
c = CDP(); c.cmd("Page.bringToFront")
FD = "document.querySelector('#appHost iframe').contentDocument"
def tr(): return c.ev(FD + ".getElementById('p-lyrics-inner').style.transform")
print("start", tr())
c.cmd("Input.dispatchMouseEvent", {"type": "mouseWheel", "x": 960, "y": 540, "deltaX": 0, "deltaY": 260, "modifiers": 0})
time.sleep(0.8)
print("real wheel down", tr())
c.cmd("Input.dispatchMouseEvent", {"type": "mouseWheel", "x": 960, "y": 540, "deltaX": 0, "deltaY": -260, "modifiers": 0})
time.sleep(0.8)
print("real wheel up", tr())
