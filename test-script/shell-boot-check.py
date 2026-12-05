import os, time
os.environ.setdefault("CDP_PORT", "9222")
os.environ.setdefault("APP_BASE", "http://127.0.0.1:8787")
from e2e_cdp import CDP, BASE
c = CDP()
c.goto(BASE + "/?shellboot=1", 5)
c.cmd("Page.bringToFront")
for _ in range(30):
    if c.ev("document.readyState==='complete' && document.querySelectorAll('.tile').length>0"):
        break
    time.sleep(0.2)
time.sleep(1.0)
print("boot initial:", c.ev("document.getElementById('musicBoot').className"))
c.ev("openApp('Apple Music')")
time.sleep(0.4)
print("0.40:", c.ev("document.getElementById('musicBoot').className"), "|", c.ev("document.getElementById('appHost').className"))
print("0.40 progress:", c.ev("Math.round(document.querySelector('#musicBoot .mbBar i').getBoundingClientRect().width)"))
c.shot("shell-music-boot-in")
time.sleep(1.0)
print("1.40:", c.ev("document.getElementById('musicBoot').className"), "|", c.ev("document.getElementById('appHost').className"))
time.sleep(1.4)
print("2.80:", c.ev("document.getElementById('musicBoot').className"), "|", c.ev("document.getElementById('appHost').className"))
c.shot("shell-music-boot-after")
time.sleep(1.0)
print("frame:", c.ev("""(function(){var d=document.getElementById('appFrame').contentDocument;return JSON.stringify({url:d.URL,cards:d.querySelectorAll('.card').length,text:d.body?d.body.innerText.slice(0,14):''})})()"""))
c.shot("shell-music-boot-final")
