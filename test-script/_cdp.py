#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""两套模式用例共用的 CDP 小工具：连接、求值、鼠标、滚轮、按键、断言收集。

用法：
    from _cdp import CDP, Checker
    c = CDP(); c.goto(BASE + "/?input=tv")
    ck = Checker("TV")
    ck.ok("T-01", "落 TV 模式", c.ev("InputMode.get()"), "tv")
    ck.manual("T-04", "Win 键被吞")
    ck.done()
"""
import json, os, sys, time, urllib.request

PORT = int(os.environ.get("CDP_PORT", "9337"))


def target():
    for t in json.load(urllib.request.urlopen("http://127.0.0.1:%d/json" % PORT)):
        if t["type"] == "page":
            return t
    raise SystemExit("no page (先起 chromium --remote-debugging-port=%d)" % PORT)


class CDP:
    def __init__(self):
        from websocket import create_connection
        self._cc = create_connection
        self.ws = create_connection(target()["webSocketDebuggerUrl"], timeout=15,
                                    skip_utf8_validation=True)
        self.i = 0
        self.enable()

    def enable(self):
        self.cmd("Page.enable")
        self.cmd("Runtime.enable")
        self.cmd("Network.enable")
        self.cmd("Network.setCacheDisabled", {"cacheDisabled": True})
        self.cmd("Emulation.setDeviceMetricsOverride",
                 {"width": 1920, "height": 1080, "deviceScaleFactor": 1, "mobile": False})

    def reconnect(self):
        try: self.ws.close()
        except Exception: pass
        self.ws = self._cc(target()["webSocketDebuggerUrl"], timeout=15, skip_utf8_validation=True)
        self.enable()

    def cmd(self, m, p=None, _retry=True):
        self.i += 1
        mid = self.i
        self.ws.send(json.dumps({"id": mid, "method": m, "params": p or {}}))
        while True:
            try:
                r = json.loads(self.ws.recv())
            except Exception:
                if not _retry: raise
                self.reconnect()
                return self.cmd(m, p, _retry=False)
            if r.get("id") == mid:
                return r

    def ev(self, expr):
        r = self.cmd("Runtime.evaluate", {"expression": expr, "awaitPromise": True, "returnByValue": True})
        res = r.get("result", {})
        if "exceptionDetails" in res:
            return {"__err": str(res["exceptionDetails"])[:300]}
        return res.get("result", {}).get("value")

    def goto(self, url, wait=2.4):
        self.cmd("Page.navigate", {"url": url})
        time.sleep(wait)

    def mouse(self, t, x, y, button="none", click=0):
        self.cmd("Input.dispatchMouseEvent", {"type": t, "x": x, "y": y, "button": button,
                                             "clickCount": click, "buttons": 1 if button == "left" else 0})

    def click(self, x, y, button="left"):
        self.cmd("Input.dispatchMouseEvent", {"type": "mousePressed", "x": x, "y": y, "button": button,
                                             "buttons": 1 if button == "left" else 2, "clickCount": 1})
        self.cmd("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": x, "y": y, "button": button,
                                             "buttons": 0, "clickCount": 1})

    def move(self, x, y):
        self.mouse("mouseMoved", x, y)

    def wheel(self, x, y, dy):
        self.cmd("Input.dispatchMouseEvent", {"type": "mouseWheel", "x": x, "y": y, "deltaX": 0, "deltaY": dy})

    def key(self, k, kc=0, ctrl=False, alt=False, shift=False):
        base = {"key": k, "windowsVirtualKeyCode": kc, "nativeVirtualKeyCode": kc,
                "modifiers": (2 if ctrl else 0) | (1 if alt else 0) | (8 if shift else 0)}
        p = dict(base); p["type"] = "keyDown"
        self.cmd("Input.dispatchKeyEvent", p)
        p2 = dict(base); p2["type"] = "keyUp"
        self.cmd("Input.dispatchKeyEvent", p2)

    def press(self, k, kc=0, wait=.5, **kw):
        self.key(k, kc, **kw); time.sleep(wait)

    # 便捷：拿某选择器第一个元素的中心点
    def center(self, sel):
        return self.ev("""(function(){var e=document.querySelector(%s);if(!e)return null;
            var r=e.getBoundingClientRect();if(!r.width)return null;
            return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)];})()""" % json.dumps(sel))


class Checker:
    """用例结果收集：每条都带用例编号，最后按 通过/失败/人工 三档汇总。"""

    def __init__(self, suite):
        self.suite = suite
        self.ok_n, self.bad, self.manual_n = [], [], []

    def ok(self, cid, name, got, want=None, pred=None):
        good = (got == want) if pred is None else bool(pred(got))
        if good: self.ok_n.append(cid)
        else: self.bad.append(cid)
        print(("  ok    %-6s %s  → %s" % (cid, name, str(got)[:140])) if good
              else ("  FAIL  %-6s %s  → %s" % (cid, name, str(got)[:140])))
        sys.stdout.flush()
        return good

    def manual(self, cid, name, why=""):
        self.manual_n.append(cid)
        print("  MAN   %-6s %s%s" % (cid, name, ("（" + why + "）") if why else ""))
        sys.stdout.flush()

    def fail_on(self, cid, name, err):
        self.bad.append(cid)
        print("  FAIL  %-6s %s  → %s" % (cid, name, str(err)[:140]))
        sys.stdout.flush()

    def done(self):
        print("")
        print("%s：通过 %d / 失败 %d / 人工 %d" % (self.suite, len(self.ok_n), len(self.bad), len(self.manual_n)))
        if self.bad:
            print("失败：" + "、".join(self.bad))
            sys.exit(1)
        return 0
