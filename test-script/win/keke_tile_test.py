#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""可可兔（keke2.app）磁贴专项验证：磁贴在、点击走"外部打开"而不是内嵌。
用法：python3 test-script/win/keke_tile_test.py   （前置同 win_input_test.py）
"""
import json, os, sys, time, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import websocket

PORT = int(os.environ.get("CDP_PORT", "9337"))
BASE = os.environ.get("APP_BASE", "http://127.0.0.1:8790")

OK, FAIL = [], []


def target():
    for t in json.load(urllib.request.urlopen("http://127.0.0.1:%d/json" % PORT)):
        if t["type"] == "page":
            return t
    raise SystemExit("no page")


class CDP:
    def __init__(self):
        self.ws = websocket.create_connection(target()["webSocketDebuggerUrl"], timeout=15,
                                              skip_utf8_validation=True)
        self.i = 0
        for m in ("Page.enable", "Runtime.enable", "Network.enable"):
            self.cmd(m)
        self.cmd("Network.setCacheDisabled", {"cacheDisabled": True})
        self.cmd("Emulation.setDeviceMetricsOverride",
                 {"width": 1920, "height": 1080, "deviceScaleFactor": 1, "mobile": False})

    def cmd(self, m, p=None):
        self.i += 1
        self.ws.send(json.dumps({"id": self.i, "method": m, "params": p or {}}))
        while True:
            r = json.loads(self.ws.recv())
            if r.get("id") == self.i:
                return r

    def ev(self, e):
        r = self.cmd("Runtime.evaluate", {"expression": e, "awaitPromise": True, "returnByValue": True})
        res = r.get("result", {})
        if "exceptionDetails" in res:
            return {"__err": str(res["exceptionDetails"])[:300]}
        return res.get("result", {}).get("value")

    def goto(self, url):
        self.cmd("Page.navigate", {"url": url})
        time.sleep(2.4)

    def click(self, x, y):
        self.cmd("Input.dispatchMouseEvent", {"type": "mousePressed", "x": x, "y": y, "button": "left",
                                              "buttons": 1, "clickCount": 1})
        self.cmd("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": x, "y": y, "button": "left",
                                              "buttons": 0, "clickCount": 1})


def check(name, got, want=None, ok=None):
    good = (got == want) if ok is None else bool(ok(got))
    (OK if good else FAIL).append(name)
    print(("  ok   " if good else "  FAIL ") + name + "  → " + str(got)[:160])


c = CDP()
c.goto(BASE + "/")
time.sleep(1.2)

print("[1] 磁贴存在且是外部打开")
names = c.ev("[].map.call(document.querySelectorAll('.tile'),function(t){return t.dataset.name})")
check("桌面上有「可可兔」磁贴", names, ok=lambda v: isinstance(v, list) and "可可兔" in v)
check("磁贴名含可可兔", c.ev("!!document.querySelector('.tile[data-name=\"可可兔\"]')"), True)
check("图标不是空 svg", c.ev("(function(){var t=document.querySelector('.tile[data-name=\"可可兔\"]');return !!(t&&t.querySelector('.ico svg path'));})()"), True)

print("[2] 点击 → 交给宿主外部打开（不内嵌）")
c.ev("""(function(){window.__sent=[];window.chrome={webview:{postMessage:function(m){window.__sent.push(m);}}};})()""")
box = c.ev("""(function(){var t=document.querySelector('.tile[data-name="可可兔"]');if(!t)return null;var r=t.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];})()""")
if box:
    c.click(box[0], box[1])
    time.sleep(1.4)
check("发出了 am-open-external", c.ev("(window.__sent||[])[0]"), ok=lambda v: isinstance(v, str) and v.startswith("am-open-external|"))
check("URL 是 https://keke2.app", c.ev("(window.__sent||[])[0]"), ok=lambda v: isinstance(v, str) and "keke2.app" in v)
check("没有内嵌打开应用壳", c.ev("document.getElementById('appHost').classList.contains('on')"), False)

print("[3] TV 模式下整块隐藏")
c.goto(BASE + "/?input=tv")
time.sleep(1.2)
tv_names = c.ev("[].map.call(document.querySelectorAll('.tile'),function(t){return t.dataset.name})")
check("TV 模式没有可可兔", tv_names, ok=lambda v: isinstance(v, list) and "可可兔" not in v)
check("TV 模式还有其他磁贴", tv_names, ok=lambda v: isinstance(v, list) and len(v) >= 3)

print("")
print("通过 %d 项，失败 %d 项" % (len(OK), len(FAIL)))
if FAIL:
    print("失败：" + "、".join(FAIL))
    sys.exit(1)
