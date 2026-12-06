import json
import os
import sys
import time

os.environ.setdefault("CDP_PORT", "9341")
os.environ.setdefault("APP_BASE", "http://127.0.0.1:8799")

from e2e_cdp import CDP, BASE
import e2e_cdp as cdp_mod

c = CDP()
c.cmd("Page.bringToFront")
c.cmd("Browser.resetPermissions")
c.ev("localStorage.removeItem('amWeatherV1')")
c.goto(BASE + "/", 7)
time.sleep(4)

snap = c.ev("""(function(){return JSON.stringify({
  text: (document.getElementById('weatherText')||{}).textContent||'',
  children: document.getElementById('weather') ? document.getElementById('weather').children.length : -1,
  sameNode: !!document.getElementById('weatherText'),
  script: !!document.querySelector('script[src^="/weather.js"]')
})})()""")
print("ip_snapshot:", snap)

# 验证有定位权限时走精确坐标，而不是出口 IP。
c.cmd("Browser.grantPermissions", {
    "origin": BASE,
    "permissions": ["geolocation"]
})
c.cmd("Emulation.setGeolocationOverride", {
    "latitude": 31.2304,
    "longitude": 121.4737,
    "accuracy": 30
})
c.goto(BASE + "/", 7)
time.sleep(7)
snap2 = c.ev("""(function(){return JSON.stringify({
  text: (document.getElementById('weatherText')||{}).textContent||'',
  children: document.getElementById('weather') ? document.getElementById('weather').children.length : -1,
  permission: navigator.permissions ? 'query-supported' : 'no-permissions',
  geo: !!navigator.geolocation
})})()""")
print("geo_snapshot:", snap2)
print("errors:", cdp_mod.ERRORS[-5:])
path = c.shot("weather-home")
print("shot:", path)

ip = json.loads(snap)
geo = json.loads(snap2)
ok_ip = "℃" in ip["text"] and ip["children"] == 2 and ip["sameNode"] and ip["script"]
ok_geo = "上海" in geo["text"] and geo["children"] == 2
if not ok_ip or not ok_geo:
    print("FAIL")
    sys.exit(1)
print("PASS")