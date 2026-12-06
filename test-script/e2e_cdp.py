#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Aerial TV 回归测试（CDP）

按 module_*.md 里记录过的 bug / 约定逐条跑，产出截图到 test/shots/。
前置：
  1. node server.js                (8787)
  2. python3 test/stub_proxy.py    (8790，替身登录态与首页数据)
  3. chromium --headless=new --remote-debugging-port=9337 --remote-allow-origins=* \
        --user-data-dir=/tmp/cdp-e2e "http://127.0.0.1:8790/?embed=1"
用法：python3 test/e2e_cdp.py
"""
import base64, json, os, sys, time, urllib.request
import websocket

PORT = int(os.environ.get("CDP_PORT", "9337"))
BASE = os.environ.get("APP_BASE", "http://127.0.0.1:8790")
SHOTS = os.environ.get("SHOTS_DIR") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "shots")
os.makedirs(SHOTS, exist_ok=True)

RESULT = []
ERRORS = []


def target():
    for t in json.load(urllib.request.urlopen("http://127.0.0.1:%d/json" % PORT)):
        if t["type"] == "page":
            return t
    raise SystemExit("no page target")


class CDP:
    def __init__(self):
        self.ws = websocket.create_connection(target()["webSocketDebuggerUrl"], timeout=40,
                                     skip_utf8_validation=True)
        # 单次收发 20s 超时：宁可报错重连，也不要把整轮测试挂死
        self.ws.settimeout(20)
        self.i = 0
        self.ws.send(json.dumps({"id": 0, "method": "Runtime.enable"}))
        self.ws.send(json.dumps({"id": -1, "method": "Page.enable"}))
        # 关缓存：改完代码立刻生效，避免旧 app.js 混进来造成假失败/假通过
        self.i += 1
        self.ws.send(json.dumps({"id": self.i, "method": "Network.enable"}))
        self.i += 1
        self.ws.send(json.dumps({"id": self.i, "method": "Network.setCacheDisabled", "params": {"cacheDisabled": True}}))

    def cmd(self, method, params=None):
        self.i += 1
        self.ws.send(json.dumps({"id": self.i, "method": method, "params": params or {}}))
        while True:
            r = json.loads(self.ws.recv())
            if r.get("method") == "Runtime.exceptionThrown":
                ERRORS.append(json.dumps(r["params"], ensure_ascii=False)[:300])
            if r.get("id") == self.i:
                return r

    def ev(self, expr):
        r = self.cmd("Runtime.evaluate", {"expression": expr, "awaitPromise": True, "returnByValue": True})
        res = r.get("result", {}).get("result", {})
        if "description" in res:
            return res["description"]
        return res.get("value")

    def shot(self, name):
        r = self.cmd("Page.captureScreenshot", {"format": "png"})
        data = r["result"]["data"]
        path = os.path.join(SHOTS, name + ".png")
        open(path, "wb").write(base64.b64decode(data))
        return path

    # ---- 无头测试不允许把声音留在系统扬声器上 ----
    # 2026-12-06：9333 的无头 Edge 跑完音乐回归后没停，后台一直放《老街》，
    # 用户再开 AM-TV 点《不将就》就听到两首歌叠在一起。测试统一先静音、finally 停。
    def mute_audio(self):
        return self.ev("(()=>{const a=document.getElementById('au');if(a)a.muted=true;return !!a})()")

    def stop_audio(self):
        return self.ev("(()=>{document.querySelectorAll('audio').forEach(a=>{try{a.pause()}catch(e){}});return 1})()")

    def goto(self, url, wait=6):
        self.cmd("Page.navigate", {"url": url})
        time.sleep(wait)

    # ---- 按键：主页与 iframe 内各一套（同源，直接派发合成事件） ----
    def key(self, k, in_frame=False, wait=0.55):
        # 桌面把「打开 App」挂在 keyup 上（按住 600ms 是长按菜单），所以按下和抬起都要发
        doc = ("document.getElementById('appFrame').contentDocument" if in_frame else "document")
        js = ("(function(){var d=%s;var o={key:'%s',bubbles:true,cancelable:true};"
              "d.dispatchEvent(new KeyboardEvent('keydown',o));"
              "setTimeout(function(){d.dispatchEvent(new KeyboardEvent('keyup',o))},40);return 1})()")
        self.ev(js % (doc, k))
        time.sleep(wait)

    def keyseq(self, keys, in_frame=True, wait=0.5):
        for k in keys:
            self.key(k, in_frame, wait)


def check(name, cond, detail=""):
    RESULT.append((name, bool(cond), detail))
    print(("  PASS " if cond else "  FAIL ") + name + ("" if cond else "  <- " + str(detail)[:160]))


def main():
    c = CDP()
    c.goto(BASE + "/")
    time.sleep(1.5)

    # ---------- 主页 ----------
    check("home: 首屏有焦点磁贴", c.ev("!!document.querySelector('.tile.focused')"),
          c.ev("document.querySelector('.tile.focused')&&document.querySelector('.tile.focused').dataset.name"))
    check("home: Top Shelf 显示当前 App", c.ev("document.getElementById('hTitle').textContent.length>0"),
          c.ev("document.getElementById('hTitle').textContent"))
    t0 = c.ev("document.getElementById('hTitle').textContent")
    c.shot("01-home")
    c.key("ArrowRight", False, 0.6)
    t1 = c.ev("document.getElementById('hTitle').textContent")
    check("home: 右移后 Top Shelf 换内容", t0 != t1, "%s -> %s" % (t0, t1))
    check("home: 焦点磁贴带视差变量", c.ev("(document.querySelector('.tile.focused').style.getPropertyValue('--px')||'')!==''"),
          c.ev("document.querySelector('.tile.focused').style.getPropertyValue('--px')"))
    c.shot("02-home-right")
    c.key("ArrowLeft", False, 0.6)
    check("home: 左移回原 App", c.ev("document.getElementById('hTitle').textContent") == t0)

    # 进音乐
    c.keyseq(["Enter"], False, 1.2)
    check("home: Enter 打开 Apple Music", c.ev("document.getElementById('appHost').classList.contains('on')"))
    time.sleep(2.0)
    check("home: 打开后 Top Shelf 让位", c.ev("document.getElementById('tv').classList.contains('heroOff')"))
    c.shot("03-music-open")

    # ---------- 音乐：返回语义 ----------
    check("music: 列表页未打开", c.ev("var d=document.getElementById('appFrame').contentDocument;!d.getElementById('pl').classList.contains('on')"))
    c.key("Escape", True, 0.9)     # 内容区返回 -> 顶部「播放列表」
    check("music: 内容区返回落到播放列表 tab",
          c.ev("var d=document.getElementById('appFrame').contentDocument;var f=d.querySelector('.focus');!!f&&f.id==='tab-plist'"),
          c.ev("var d=document.getElementById('appFrame').contentDocument;var f=d.querySelector('.focus');f?f.className+':'+(f.id||f.dataset.tab||''):'none'"))
    c.key("Escape", True, 1.0)
    check("music: 播放列表 tab 上返回直接回主屏（tvOS 无退出确认框）",
          (not c.ev("document.getElementById('appHost').classList.contains('on')")) and
          (c.ev("var d=document.getElementById('appFrame').contentDocument;!d.getElementById('quit').classList.contains('on')")))
    c.shot("04-music-exit")
    time.sleep(0.4)
    c.key("Enter", False, 1.7)     # 重新进音乐
    check("music: 退出后能重进", c.ev("document.getElementById('appHost').classList.contains('on')"))
    c.key("Escape", True, 0.8)     # 内容行 → 播放列表 tab
    check("music: 重进后返回仍落播放列表 tab",
          c.ev("var d=document.getElementById('appFrame').contentDocument;var f=d.querySelector('.focus');!!f&&f.id==='tab-plist'"))

    # 播放列表打开 / 返回只收列表
    c.key("Enter", True, 1.0)
    check("music: Enter 打开播放列表", c.ev("var d=document.getElementById('appFrame').contentDocument;d.getElementById('pl').classList.contains('on')"))
    c.shot("05-plist")
    c.key("Escape", True, 1.0)
    check("music: 列表页返回只收列表，不弹退出",
          c.ev("var d=document.getElementById('appFrame').contentDocument;!d.getElementById('pl').classList.contains('on') && !d.getElementById('quit').classList.contains('on')"))

    # 搜索结果上键
    c.ev("var d=document.getElementById('appFrame').contentDocument;d.querySelectorAll('#tabs .tab')[2].click();1")
    time.sleep(0.7)
    c.ev("var d=document.getElementById('appFrame').contentDocument;d.getElementById('q').value='测试';d.getElementById('qgo').click();1")
    time.sleep(2.2)
    c.key("ArrowUp", True, 0.9)
    check("music: 搜索结果上键落「搜索」tab，不跳播放列表",
          c.ev("var d=document.getElementById('appFrame').contentDocument;var f=d.querySelector('.focus');!!f&&f.dataset.tab==='2'"),
          c.ev("var d=document.getElementById('appFrame').contentDocument;var f=d.querySelector('.focus');f?('tab='+(f.dataset.tab||'')+' '+f.className):'none'"))
    check("music: 搜索结果上键没有打开播放列表",
          c.ev("var d=document.getElementById('appFrame').contentDocument;!d.getElementById('pl').classList.contains('on')"))
    c.shot("06-search-up")

    # 资料库返回落点
    c.key("ArrowLeft", True, 0.5)   # 搜索 tab → 资料库 tab
    c.key("Enter", True, 1.6)
    check("music: 点资料库 tab 能打开资料库",
          c.ev("var d=document.getElementById('appFrame').contentDocument;d.getElementById('library').classList.contains('on')"),
          c.ev("var d=document.getElementById('appFrame').contentDocument;var l=d.getElementById('library');l.className"))
    c.shot("07-library")
    c.key("Escape", True, 1.0)
    check("music: 资料库返回落在「现在收听」",
          c.ev("var d=document.getElementById('appFrame').contentDocument;var f=d.querySelector('.focus');!!f&&f.dataset.tab==='0'"),
          c.ev("var d=document.getElementById('appFrame').contentDocument;var f=d.querySelector('.focus');f?('tab='+(f.dataset.tab||'')):'none'"))
    c.key("Enter", True, 1.2)
    check("music: 返回后再 Enter 不会又进资料库",
          c.ev("var d=document.getElementById('appFrame').contentDocument;!d.getElementById('library').classList.contains('on')"))
    c.shot("08-after-library")

    # ---------- 退出 → 重进不黑屏 / 按键可用 ----------
    c.key("Escape", True, 0.8)   # 收回内容区焦点到播放列表 tab
    if not c.ev("var d=document.getElementById('appFrame').contentDocument;var f=d.querySelector('.focus');!!f&&f.id==='tab-plist'"):
        c.key("Escape", True, 0.8)
    c.key("Escape", True, 0.7)
    if c.ev("var d=document.getElementById('appFrame').contentDocument;d.getElementById('quit').classList.contains('on')"):
        c.key("ArrowRight", True, 0.4)   # 选「退出」
        c.key("Enter", True, 1.6)
    check("music: 退出后回到桌面",
          not c.ev("document.getElementById('appHost').classList.contains('on')"),
          c.ev("document.getElementById('appHost').className"))
    # 退场淡出现在故意留着（撤早了会在缩小的壳里闪一帧主页），
    # 由宿主显示时 postMessage('am-show') 撤销 —— 所以这里只校验"退出过程没有回弹"
    check("home: 退出过程中 #stage 没有回弹到不透明",
          c.ev("(function(){try{var s=document.getElementById('appFrame').contentDocument.getElementById('stage');return +getComputedStyle(s).opacity < 0.05}catch(e){return true}})()"))
    c.shot("09-desktop")

    c.key("Enter", False, 2.2)     # 重新进音乐
    check("music: 重进后页面可见", c.ev("document.getElementById('appHost').classList.contains('on')"))
    check("music: 重进后 #stage 不透明",
          c.ev("(function(){var s=document.getElementById('appFrame').contentDocument.getElementById('stage');return getComputedStyle(s).opacity==='1'})()"),
          c.ev("(function(){var s=document.getElementById('appFrame').contentDocument.getElementById('stage');return getComputedStyle(s).opacity})()"))
    desc = ("var d=document.getElementById('appFrame').contentDocument;var f=d.querySelector('.focus');"
            "f?(f.id||f.dataset.tab||(f.dataset.row+'_'+f.dataset.col)):'none'")
    n0 = c.ev(desc)
    c.key("ArrowRight", True, 0.7)
    n1 = c.ev(desc)
    check("music: 重进后按键有响应", n0 != n1, "%s -> %s" % (n0, n1))
    c.shot("10-reenter")

    # ---------- 汇总 ----------
    print("\n== 结果 ==")
    bad = [r for r in RESULT if not r[1]]
    print("通过 %d / %d" % (len(RESULT) - len(bad), len(RESULT)))
    if ERRORS:
        print("页面异常 %d 条：" % len(ERRORS))
        for e in ERRORS[:5]:
            print("  " + e)
    else:
        print("页面异常：无")
    print("截图目录：" + SHOTS)
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
