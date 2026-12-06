import json
import os
import time
import urllib.error
import urllib.request

os.environ.setdefault("CDP_PORT", "9342")
os.environ.setdefault("APP_BASE", "http://127.0.0.1:8792")
from e2e_cdp import CDP

BASE = os.environ["APP_BASE"]
TOKEN = os.environ.get("PHONE_TOKEN", "y9tq85z7")
PREFIX = BASE + "/r/" + TOKEN


def state():
    return json.load(urllib.request.urlopen(PREFIX + "/api/state", timeout=5))


def delete_src(src):
    body = json.dumps({"src": src}).encode()
    req = urllib.request.Request(PREFIX + "/api/wall/delete", data=body,
                                 headers={"content-type": "application/json"}, method="POST")
    try:
        return 200, json.load(urllib.request.urlopen(req, timeout=5))
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", "replace")
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, {"error": raw}


def point_for(src):
    r = c.ev("""(function(){
      var el=[...document.querySelectorAll('.wall')].find(function(x){
        var m=x.querySelector('img,video'); return m && (m.getAttribute('src')||'').indexOf(%s)>=0;
      });
      if(!el) return '';
      var b=el.getBoundingClientRect();
      return JSON.stringify({x:b.x+b.width/2,y:b.y+b.height/2});
    })()""" % json.dumps(src))
    return json.loads(r) if r else None


def long_press(pt):
    c.cmd("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{
        "x": pt["x"], "y": pt["y"], "radiusX": 1, "radiusY": 1, "force": 1, "id": 0
    }]})
    time.sleep(0.9)
    on = c.ev("document.getElementById('wallSheet').classList.contains('on')")
    c.cmd("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    time.sleep(0.25)
    return on, c.ev("document.getElementById('wallSheet').classList.contains('on')")


def delete_current_from_sheet():
    c.ev("document.getElementById('wallSheetDel').click()")
    time.sleep(0.7)


c = CDP()
c.cmd("Emulation.setDeviceMetricsOverride", {"width": 390, "height": 844, "deviceScaleFactor": 2, "mobile": True})
c.cmd("Emulation.setTouchEmulationEnabled", {"enabled": True, "maxTouchPoints": 1})
c.goto(PREFIX + "/", 4)
time.sleep(0.8)

before = state()
print("initial walls:", len(before["walls"]), "current:", before["settings"]["wallSrc"])
if len(before["walls"]) < 2:
    raise SystemExit("fixture needs at least 2 walls")

# 连续长按并删除，直到只剩一张。每轮都验证长按松手后操作表仍然打开。
while len(state()["walls"]) > 1:
    st = state()
    src = st["settings"]["wallSrc"]
    # 优先删当前壁纸，顺便验证 fallback
    target = src if any(w["src"] == src for w in st["walls"]) else st["walls"][0]["src"]
    pt = point_for(target)
    if not pt:
        raise SystemExit("wall not found in page: " + target)
    opened, stayed = long_press(pt)
    print("longpress", target, "opened:", opened, "stayed:", stayed)
    if not opened or not stayed:
        raise SystemExit("longpress sheet did not stay open")
    if len(state()["walls"]) <= 1:
        raise SystemExit("unexpected state during delete")
    c.shot("phone-all-longpress") if len(state()["walls"]) == len(before["walls"]) else None
    delete_current_from_sheet()
    after = state()
    print("after delete:", len(after["walls"]), "current:", after["settings"]["wallSrc"])
    if len(after["walls"]) != len(st["walls"]) - 1:
        raise SystemExit("wall count did not decrement")

last = state()
print("last walls:", len(last["walls"]), "last src:", last["walls"][0]["src"])
if len(last["walls"]) != 1:
    raise SystemExit("expected exactly one wall")

# 最后一张：长按不能弹操作表，只提示；✕ 也不能弹操作表。
last_src = last["walls"][0]["src"]
pt = point_for(last_src)
if not pt:
    raise SystemExit("last wall not found in page")
opened, _ = long_press(pt)
print("last longpress sheet:", opened, "toast:", c.ev("document.getElementById('toast').textContent"))
if opened:
    raise SystemExit("last wall should not open delete sheet")
c.ev("document.querySelector('.wall .del').click()")
time.sleep(0.3)
print("last x sheet:", c.ev("document.getElementById('wallSheet').classList.contains('on')"))
print("last x toast:", c.ev("document.getElementById('toast').textContent"))
c.shot("phone-all-one-left")

# 绕过前端直接打 API：服务端也必须拒绝删最后一张
code, body = delete_src(last_src)
print("last api:", code, body)
if code != 400 or "至少保留一张" not in (body.get("error") or ""):
    raise SystemExit("server did not block deleting last wall")

print("PASS")
