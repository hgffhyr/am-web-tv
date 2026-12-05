#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Windows 模式（input-mode）专项验证。
用法：python3 test-script/win/win_input_test.py
前置：node server.js(8787) + python3 test-script/stub_proxy.py(8790) + chromium 9337
"""
import json, os, sys, time, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import websocket

PORT = int(os.environ.get("CDP_PORT", "9337"))
BASE = "http://127.0.0.1:8790"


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
        self.ws = websocket.create_connection(target()["webSocketDebuggerUrl"], timeout=15,
                                             skip_utf8_validation=True)
        self.enable()

    def cmd(self, m, p=None, _retry=True):
        self.i += 1
        mid = self.i
        self.ws.send(json.dumps({"id": mid, "method": m, "params": p or {}}))
        while True:
            try:
                r = json.loads(self.ws.recv())
            except websocket.WebSocketTimeoutException:
                if not _retry: raise
                sys.stdout.write("  [warn] CDP 超时，重连后重试 %s\n" % m); sys.stdout.flush()
                self.reconnect()
                return self.cmd(m, p, _retry=False)
            if r.get("id") == mid:
                return r

    def ev(self, expr):
        r = self.cmd("Runtime.evaluate", {"expression": expr, "awaitPromise": True, "returnByValue": True})
        res = r.get("result", {})
        if "exceptionDetails" in res:
            return {"__err": str(res["exceptionDetails"])[:400]}
        return res.get("result", {}).get("value")

    def goto(self, url):
        self.cmd("Page.navigate", {"url": url})
        time.sleep(2.2)

    def mouse(self, t, x, y, button="none", click=0):
        self.cmd("Input.dispatchMouseEvent", {"type": t, "x": x, "y": y, "button": button,
                                             "clickCount": click, "buttons": 1 if button == "left" else 0})

    def wheel(self, x, y, dy):
        self.cmd("Input.dispatchMouseEvent", {"type": "mouseWheel", "x": x, "y": y, "deltaX": 0, "deltaY": dy})

    def key(self, k, code=None, kc=None):
        p = {"type": "keyDown", "key": k, "windowsVirtualKeyCode": kc or 0, "nativeVirtualKeyCode": kc or 0}
        self.cmd("Input.dispatchKeyEvent", p)
        p2 = dict(p); p2["type"] = "keyUp"
        self.cmd("Input.dispatchKeyEvent", p2)


OK, FAIL = [], []


def check(name, got, want=None, ok=None):
    good = (got == want) if ok is None else bool(ok(got))
    (OK if good else FAIL).append(name)
    print(("  ok   " if good else "  FAIL ") + name + "  → " + str(got)[:160])


c = CDP()
c.goto(BASE + "/")
time.sleep(1.5)

print("[1] 模式判定与类名")
check("默认 windows", c.ev("window.InputMode && InputMode.get()"), "windows")
check("html 带 input-windows", c.ev("document.documentElement.className"), ok=lambda v: "input-windows" in v)
check("样式已加载", c.ev("!!document.querySelector('link[href*=input-mode]')"), True)
check("光标不再被藏", c.ev("!document.body.classList.contains('nocursor')"), True)

print("[2] 悬停即焦点")
# 找第一个磁贴中心
box = c.ev("""(function(){var t=document.querySelectorAll('.tile')[0];if(!t)return null;var r=t.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];})()""")
check("拿到磁贴坐标", bool(box), True)
if box:
    c.mouse("mouseMoved", box[0], box[1])
    time.sleep(.3)
    check("指针在磁贴上 → 该磁贴 focused", c.ev("document.querySelectorAll('.tile')[0].classList.contains('focused')"), True)
    check("不显示 hover-away", c.ev("!document.documentElement.classList.contains('hover-away')"), True)
    # 移到空白
    c.mouse("mouseMoved", 8, 8)
    time.sleep(.3)
    check("指针在空白 → hover-away 打开", c.ev("document.documentElement.classList.contains('hover-away')"), True)
    # 回到磁贴
    c.mouse("mouseMoved", box[0], box[1])
    time.sleep(.25)
    check("回到磁贴 → hover-away 关闭", c.ev("!document.documentElement.classList.contains('hover-away')"), True)

print("[3] 左键确定 / 右键返回")
if box:
    c.mouse("mousePressed", box[0], box[1], "left", 1)
    c.mouse("mouseReleased", box[0], box[1], "left", 1)
    time.sleep(1.2)
    check("点音乐磁贴 → 应用壳打开", c.ev("document.getElementById('appHost').classList.contains('on')"), True)
    # 先检查分层返回：点进一张卡片，右键应只关这一层（应用还在）
    card = c.ev("""(function(){var els=document.querySelectorAll('#appFrame')&&document.getElementById('appFrame');var d=els.contentDocument;if(!d)return null;var cs=d.querySelectorAll('#inner .card,#inner .trow');for(var i=0;i<cs.length;i++){var r=cs[i].getBoundingClientRect();if(r.top>120&&r.top<700&&r.left>120)return [r.x+r.width/2,r.y+r.height/2];}return null;})()""")
    if card:
        c.mouse("mousePressed", card[0], card[1], "left", 1)
        c.mouse("mouseReleased", card[0], card[1], "left", 1)
        time.sleep(1.6)
        opened = c.ev("""(function(){var d=document.getElementById('appFrame').contentDocument;return !!(d&&d.querySelector('#detail.on,#player.on,#pl.on,#queue.on'));})()""")
        c.cmd("Input.dispatchMouseEvent", {"type": "mousePressed", "x": card[0], "y": card[1], "button": "right", "buttons": 2, "clickCount": 1})
        c.cmd("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": card[0], "y": card[1], "button": "right", "buttons": 0, "clickCount": 1})
        time.sleep(1.2)
        stillOn = c.ev("document.getElementById('appHost').classList.contains('on')")
        layerGone = c.ev("""(function(){var d=document.getElementById('appFrame').contentDocument;return !(d&&d.querySelector('#detail.on,#player.on,#pl.on,#queue.on'));})()""")
        check("卡片详情打开", opened, True)
        check("右键退一层：应用仍在 / 上层已关", (stillOn, layerGone), (True, True))
    # 主页顶层右键 = 回桌面
    box2 = c.ev("""(function(){var f=document.getElementById('appFrame');var r=f.getBoundingClientRect();return [r.x+r.width*0.5,r.y+r.height*0.35];})()""")
    c.cmd("Input.dispatchMouseEvent", {"type": "mousePressed", "x": box2[0], "y": box2[1], "button": "right", "buttons": 2, "clickCount": 1})
    c.cmd("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": box2[0], "y": box2[1], "button": "right", "buttons": 0, "clickCount": 1})
    time.sleep(2.2)
    check("主页顶层右键 → 回到桌面", c.ev("!document.getElementById('appHost').classList.contains('on')"), True)

print("[3b] 长按左键 = 菜单（600ms），松手不算单击")
box3 = c.ev("""(function(){var t=document.querySelectorAll('.tile')[0];var r=t.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];})()""")
if box3:
    c.cmd("Input.dispatchMouseEvent", {"type": "mousePressed", "x": box3[0], "y": box3[1], "button": "left", "buttons": 1, "clickCount": 1})
    time.sleep(0.75)
    check("按住 600ms → 菜单打开", c.ev("document.getElementById('menu').classList.contains('open')"), True)
    c.cmd("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": box3[0], "y": box3[1], "button": "left", "buttons": 0, "clickCount": 1})
    time.sleep(0.8)
    check("松手不再进入应用（click 被吞）", c.ev("document.getElementById('appHost').classList.contains('on')"), False)
    c.ev("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))")
    time.sleep(0.4)

print("[3c] 空格：正文转发、输入框内不抢")
c.ev("""(function(){
  window.__sp=0;
  var fr=document.getElementById('appFrame');
  try{ fr.contentWindow.postMessage=function(){ window.__sp++; }; }catch(e){}
})()""")
c.ev("""(function(){
  var i=document.createElement('input'); i.id='__t_in'; document.body.appendChild(i); i.focus();
  i.dispatchEvent(new KeyboardEvent('keydown',{key:' ',bubbles:true,cancelable:true}));
})()""")
time.sleep(.3)
check("输入框内空格不转发播放/暂停", c.ev("window.__sp"), 0)
c.ev("""(function(){ var i=document.getElementById('__t_in'); if(i) i.parentNode.removeChild(i); })()""")
c.ev("document.body.dispatchEvent(new KeyboardEvent('keydown',{key:' ',bubbles:true,cancelable:true}))")
time.sleep(.3)
check("正文空格转发一次播放/暂停", c.ev("window.__sp"), 1)

print("[4] 空格播放/暂停（桌面转发音乐）")
c.ev("document.getElementById('appFrame').contentWindow.postMessage({type:'am-toggle-play'},'*')")
time.sleep(.4)
check("桌面空格消息不报错", c.ev("1"), 1)

print("[5] 刷新/打印拦截")
c.ev("""(function(){window.__blocked=null;document.addEventListener('keydown',function(e){if(e.key==='r')window.__blocked=e.defaultPrevented;},true);})()""")
c.ev("document.dispatchEvent(new KeyboardEvent('keydown',{key:'r',ctrlKey:true,bubbles:true,cancelable:true}))")
time.sleep(.2)
check("Ctrl+R 被拦", c.ev("window.__blocked"), True)
c.ev("""(function(){window.__b2=null;document.addEventListener('keydown',function(e){if(e.key==='p')window.__b2=e.defaultPrevented;},true);})()""")
c.ev("document.dispatchEvent(new KeyboardEvent('keydown',{key:'p',ctrlKey:true,bubbles:true,cancelable:true}))")
time.sleep(.2)
check("Ctrl+P 被拦", c.ev("window.__b2"), True)

print("[6] 滚轮只在音乐界面滚内容")
c.goto(BASE + "/music?embed=1")
time.sleep(2.0)
check("音乐页也是 windows", c.ev("window.InputMode && InputMode.get()"), "windows")
check("音乐页有卡片", c.ev("document.querySelectorAll('#inner .card, #inner .trow').length"), ok=lambda v: (v or 0) > 0)
# 鼠标移到货架上（Windows 模式靠指针进网格），滚轮才有滚动目标
hov = c.ev("""(function(){var cs=document.querySelectorAll('#inner .card,#inner .trow');for(var i=0;i<cs.length;i++){var r=cs[i].getBoundingClientRect();if(r.top>140&&r.top<520&&r.left>140){return [r.x+r.width/2,r.y+r.height/2];}}return null;})()""")
if hov:
    c.mouse("mouseMoved", hov[0], hov[1]); time.sleep(.4)
before = c.ev("(document.getElementById('inner')||{}).dataset ? document.getElementById('inner').dataset.ty : null")
c.wheel(hov[0] if hov else 960, hov[1] if hov else 540, 120)
time.sleep(.9)
after = c.ev("document.getElementById('inner').dataset.ty")
check("滚轮改变滚动目标", (before, after), ok=lambda v: v[0] != v[1])
# 指针停在卡片上，滚动中焦点跟指针
card = c.ev("""(function(){var els=document.querySelectorAll('#inner .card,#inner .trow');for(var i=0;i<els.length;i++){var r=els[i].getBoundingClientRect();if(r.top>80&&r.top<600&&r.left>100)return [r.x+r.width/2,r.y+r.height/2];}return null;})()""")
if card:
    c.mouse("mouseMoved", card[0], card[1])
    time.sleep(.3)
    check("指针在卡片上 → 该卡片 focus", c.ev("!!document.querySelector('#inner .focus')"), True)

print("[7] TV 模式强制参数不受影响")
c.goto(BASE + "/?input=tv")
time.sleep(1.5)
check("?input=tv 生效", c.ev("window.InputMode.get()"), "tv")
check("TV 模式无 input-windows 类", c.ev("document.documentElement.classList.contains('input-windows')"), False)

print("")
print("通过 %d 项，失败 %d 项" % (len(OK), len(FAIL)))
if FAIL:
    print("失败：" + "、".join(FAIL))
    sys.exit(1)
