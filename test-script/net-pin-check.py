import os, time
os.environ.setdefault("CDP_PORT", "9222")
os.environ.setdefault("APP_BASE", "http://127.0.0.1:8787")
from e2e_cdp import CDP, BASE
c = CDP()
c.goto(BASE + "/?netpin=1", 4)
c.cmd("Page.bringToFront")
time.sleep(1)
c.cmd("Network.setBlockedURLs", {"urls": ["*json/net/status*"]})
fake_net = {"t": int(time.time()*1000), "wifi": {"present": True, "name": "WLAN", "state": "connected", "ssid": "1010", "signal": 99, "auth": "WPA2-Personal", "band": "", "channel": "161", "saved": True}}
fake_list = {"t": int(time.time()*1000), "nets": [
    {"ssid": "1010", "hidden": False, "auth": "WPA2-Personal", "encryption": "CCMP", "signal": 99, "band": "", "channel": "161", "saved": True},
    {"ssid": "HUAWEI-ws5200", "hidden": False, "auth": "WPA2-Personal", "encryption": "CCMP", "signal": 88, "band": "", "channel": "1", "saved": False},
    {"ssid": "1012-2", "hidden": False, "auth": "WPA2-Personal", "encryption": "CCMP", "signal": 61, "band": "", "channel": "6", "saved": False}
]}
c.ev("sessionStorage.setItem('amNetStatus', %r); sessionStorage.setItem('amNetNets', %r); 1" % (__import__('json').dumps(fake_net), __import__('json').dumps(fake_list)))
c.ev("openCCNet('wifi')")
time.sleep(0.6)
print(c.ev("""(function(){var v=document.getElementById('view');var cards=v.querySelectorAll('.card');return JSON.stringify({text:v.innerText.replace(/\\s+/g,' ').slice(0,100),cards:cards.length,first:cards[0]?cards[0].innerText.replace(/\\s+/g,' '):'',pin:!!v.querySelector('.card.pin'),pinText:v.querySelector('.card.pin')?v.querySelector('.card.pin').innerText.replace(/\\s+/g,' '):'',scroll:v.querySelector('.card.pin')?getComputedStyle(v.querySelector('.card.pin')).position:''})})()"""))
c.shot("net-pin-connected")
c.cmd("Network.setBlockedURLs", {"urls": []})
