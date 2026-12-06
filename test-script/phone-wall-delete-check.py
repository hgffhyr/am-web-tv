import os, time, json, base64, urllib.request
os.environ.setdefault("CDP_PORT", "9342")
os.environ.setdefault("APP_BASE", "http://127.0.0.1:8792")
from e2e_cdp import CDP, BASE

PREFIX = "http://127.0.0.1:8792/r/2n8a68yw"
SOURCE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "shots", "phone-looks-390.png")


def get_state():
    return json.load(urllib.request.urlopen(PREFIX + "/api/state", timeout=5))


def post_upload():
    with open(SOURCE, "rb") as f:
        data = f.read()
    req = urllib.request.Request(PREFIX + "/api/upload?name=e2e-wall.png", data=data, method="POST")
    return json.load(urllib.request.urlopen(req, timeout=10))


def delete_src(src):
    body = json.dumps({"src": src}).encode()
    req = urllib.request.Request(PREFIX + "/api/wall/delete", data=body,
                                 headers={"content-type": "application/json"}, method="POST")
    return json.load(urllib.request.urlopen(req, timeout=5))


up = post_upload()
test_src = up["src"]
print("uploaded", test_src)
c = CDP()
c.cmd("Emulation.setDeviceMetricsOverride", {"width": 390, "height": 844, "deviceScaleFactor": 2, "mobile": True})
c.cmd("Emulation.setTouchEmulationEnabled", {"enabled": True, "maxTouchPoints": 1})
c.goto(PREFIX + "/", 5)
time.sleep(1)

r = c.ev("""(function(){
  var el=[...document.querySelectorAll('.wall')].find(function(x){return x.querySelector('img')&&x.querySelector('img').src.indexOf('%s')>=0});
  if(!el) return '';
  var b=el.getBoundingClientRect();
  return JSON.stringify({x:b.x+b.width/2,y:b.y+b.height/2});
})()""" % test_src)
if not r:
    raise SystemExit("test wallpaper not found in page")
pt = json.loads(r)
print("wall point", pt)

c.ev("document.querySelector('.wall img[src*=\"%s\"]').closest('.wall').querySelector('.del').click()" % test_src)
time.sleep(0.4)
print("x sheet:", c.ev("document.getElementById('wallSheet').className"))
c.ev("document.getElementById('wallSheetCancel').click()")
time.sleep(0.35)
print("cancel:", c.ev("document.getElementById('wallSheet').className"))

c.cmd("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{
    "x": pt["x"], "y": pt["y"], "radiusX": 1, "radiusY": 1, "force": 1, "id": 0
}]})
time.sleep(1.4)
print("sheet:", c.ev("JSON.stringify({on:document.getElementById('wallSheet').classList.contains('on'),aria:document.getElementById('wallSheet').getAttribute('aria-hidden')})"))
c.shot("phone-wall-longpress")
c.cmd("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
time.sleep(0.25)
print("current after longpress:", get_state()["settings"]["wallSrc"])

c.ev("document.getElementById('wallSheetDel').click()")
after = get_state()
for _ in range(8):
    if all(w["src"] != test_src for w in after["walls"]):
        break
    time.sleep(0.5)
    after = get_state()
print("sheet after delete:", c.ev("document.getElementById('wallSheet').className"))
print("deleted?", all(w["src"] != test_src for w in after["walls"]))
time.sleep(0.8)
c.shot("phone-wall-deleted")

builtin = c.ev("""(function(){var el=document.querySelector('.wall img[src*="/walls/aerial-1.jpg"]');if(!el)return '';var b=el.closest('.wall').getBoundingClientRect();return JSON.stringify({x:b.x+b.width/2,y:b.y+b.height/2})})()""")
if builtin:
    bp = json.loads(builtin)
    c.cmd("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{
        "x": bp["x"], "y": bp["y"], "radiusX": 1, "radiusY": 1, "force": 1, "id": 0
    }]})
    time.sleep(0.8)
    print("builtin sheet:", c.ev("document.getElementById('wallSheet').className"))
    print("builtin toast:", c.ev("document.getElementById('toast').textContent"))
    c.cmd("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
if any(w["src"] == test_src for w in after["walls"]):
    delete_src(test_src)
