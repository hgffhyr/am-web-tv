#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""契约级回归：把 module_*.md 里写死的行为逐条跑一遍

覆盖模块：
  module_focus_contract.md   FSM 接口面 / 各状态登记 / crossRowFirst / onBlocked / lvl·page
  module_scroll_contract.md  ScrollEngine 接口与收敛 / CSS 不再有 transition
  module_music_contract.md   返回语义、行内跳转、边界反馈、/json/now-playing
  module_shell_contract.md   /json/ping、/json/alive、/json/minimize、/json/aerial/show、F11
用法：python3 test/e2e_contracts.py
"""
import json, os, sys, time, urllib.request, urllib.error
from e2e_cdp import CDP, check, RESULT, ERRORS, BASE, SHOTS

API = os.environ.get("API_BASE", "http://127.0.0.1:8787")


def http(path, method="GET", body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(API + path, data=data, method=method,
                                 headers={"Content-Type": "application/json"} if data else {})
    with urllib.request.urlopen(req, timeout=8) as r:
        return r.status, json.loads(r.read().decode() or "{}")


def section(t):
    print("\n-- " + t + " --")


def num(c, expr, default=-1):
    """CDP 有时把数字回成字符串，这里统一转成 int"""
    v = c.ev(expr)
    try:
        return int(float(v))
    except Exception:
        return default


# ============ 1. FSM 接口面（module_focus_contract §3） ============
def test_fsm_api(c):
    section("FSM 接口面 / §3")
    need = ["define", "push", "pop", "replace", "move", "key", "goto", "link",
            "active", "nodes", "trace", "dump", "page", "sync"]
    missing = c.ev("(function(){var f=window.FSM||{};var need=%s;return need.filter(function(k){return typeof f[k]!=='function'})})()" % json.dumps(need))
    check("FSM: 对外方法齐全", not missing, missing)
    check("FSM: depth/stack 是数字与数组",
          c.ev("typeof FSM.depth==='number' && Array.isArray(FSM.stack)"))
    check("FSM: 桌面栈底是 home", c.ev("FSM.active() && FSM.active().id") == "home",
          c.ev("FSM.active() && FSM.active().id"))
    n_tiles = c.ev("document.querySelectorAll('#plateRow .tile, #grid .tile').length")
    check("FSM: home 节点数 = 磁贴数", c.ev("FSM.nodes('home').length") == n_tiles,
          "%s vs %s" % (c.ev("FSM.nodes('home').length"), n_tiles))
    # §4/§6：节点带 lvl/page；dump 与 nodes 一致
    check("FSM: 节点带 page 标签（home）",
          c.ev("(function(){var ns=FSM.dump('home').home.nodes;return ns.length>0 && ns[0].page==='home'})()"))
    check("FSM: dump('home').nodes 与 nodes() 数一致",
          c.ev("FSM.dump('home').home.nodes.length") == c.ev("FSM.nodes('home').length"),
          "%s vs %s" % (c.ev("FSM.dump('home').home.nodes.length"), c.ev("FSM.nodes('home').length")))
    check("FSM: page() 取栈顶页面", c.ev("FSM.page()") == "home", c.ev("FSM.page()"))
    tr = c.ev("JSON.stringify((FSM.trace(1)||[]).slice(-1)[0]||{})")
    check("FSM: trace 记录带 page/lvl", '"page"' in (tr or ""), tr)


# ============ 2. 桌面各面板（module_focus_contract §6） ============
def test_home_panels(c):
    section("桌面面板 / §6")
    c.goto(BASE + "/", 6)
    c.key("ArrowUp", False, 0.8)          # 第一排再上 → 控制中心
    check("cc: 第一排上键打开控制中心",
          c.ev("document.getElementById('cc').classList.contains('open')"),
          c.ev("document.getElementById('cc').className"))
    check("cc: 状态机切到 cc", c.ev("FSM.active() && FSM.active().id") == "cc",
          c.ev("FSM.active() && FSM.active().id"))
    ncc = num(c, "FSM.nodes('cc').length")
    check("cc: 节点数 ≥3（网络/设置/音量/宽条）", ncc >= 3, ncc)
    c.key("ArrowDown", False, 0.5)        # → 音量条
    check("cc: 下键到音量条",
          c.ev("!!document.querySelector('#cc .ccSlider.on')"),
          c.ev("(document.querySelector('#cc .ccSlider')||{}).className"))
    v0 = c.ev("document.getElementById('volVal').textContent")
    c.key("ArrowRight", False, 0.7)       # 音量条左右是调值
    v1 = c.ev("document.getElementById('volVal').textContent")
    check("cc: 音量条右键改的是值", v1 != v0, "%s -> %s" % (v0, v1))
    c.shot("11-cc")
    c.key("Escape", False, 0.7)
    check("cc: 返回关闭控制中心", not c.ev("document.getElementById('cc').classList.contains('open')"))
    check("cc: 关闭后栈回 home", c.ev("FSM.active() && FSM.active().id") == "home")

    # 个性化：重新回桌面，cc → 音量条 → 宽条 → Enter
    c.goto(BASE + "/", 5)
    c.key("ArrowUp", False, 0.7)
    c.key("ArrowDown", False, 0.4)
    c.key("ArrowDown", False, 0.4)
    c.key("Enter", False, 1.0)
    check("pers: 宽条 Enter 打开个性化",
          c.ev("document.getElementById('pers').classList.contains('open')"),
          c.ev("document.getElementById('pers').className"))
    rows = num(c, "document.querySelectorAll('#persList [data-focus]').length")
    check("pers: 行数 ≥5", rows >= 5, rows)
    first = c.ev("(document.querySelector('#persList .on')||document.querySelector('#persList [data-focus]')).dataset.focus")
    c.key("ArrowDown", False, 0.5)
    second = c.ev("(document.querySelector('#persList .on')||{}).dataset && document.querySelector('#persList .on').dataset.focus")
    check("pers: 下键换行", first != second, "%s -> %s" % (first, second))
    c.shot("12-pers")
    c.key("Escape", False, 0.7)
    check("pers: 返回关闭", not c.ev("document.getElementById('pers').classList.contains('open')"))

    # 长按菜单：重新回桌面，按住 Enter 600ms
    c.goto(BASE + "/", 5)
    c.ev("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));1")
    time.sleep(0.85)
    c.ev("document.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',bubbles:true,cancelable:true}));1")
    time.sleep(0.4)
    check("menu: 长按打开应用菜单",
          c.ev("document.getElementById('menu').classList.contains('open')"),
          c.ev("document.getElementById('menu').className"))
    nitems = num(c, "document.querySelectorAll('#menu .mItem').length")
    check("menu: 6 项", nitems == 6, nitems)
    idx0 = c.ev("(document.querySelector('#menu .mItem.on')||{}).textContent")
    for _ in range(6):
        c.key("ArrowDown", False, 0.12)
    idx6 = c.ev("(document.querySelector('#menu .mItem.on')||{}).textContent")
    check("menu: 上下循环（6 次回到同项）", idx0 == idx6, "%s vs %s" % (idx0, idx6))
    c.shot("13-menu")
    # 「更换图标」= 第 3 项：↑ 回到第 1 项，再下两次
    for _ in range(6):
        c.key("ArrowDown", False, 0.12)
    c.key("ArrowDown", False, 0.2)
    c.key("ArrowDown", False, 0.3)
    c.key("Enter", False, 1.2)
    check("icons: 菜单进入图标库",
          c.ev("document.getElementById('icons').classList.contains('open')"),
          c.ev("document.getElementById('icons').className"))
    nice = num(c, "document.querySelectorAll('#icons .cand').length")
    check("icons: 9 格", nice >= 9, nice)
    c.key("ArrowLeft", False, 0.3)        # 环绕
    check("icons: 可环绕（左键仍停在节点上）",
          c.ev("!!document.querySelector('#icons .cand.on')"))
    c.key("Escape", False, 0.7)
    check("icons: 返回关闭", not c.ev("document.getElementById('icons').classList.contains('open')"))


# ============ 3. 音乐网格：crossRowFirst / blocked / lvl·hop ============
def test_music_grid(c):
    section("音乐网格 / §8 crossRowFirst + onBlocked")
    c.key("Enter", False, 2.4)            # 从桌面进音乐
    if not c.ev("document.getElementById('appHost').classList.contains('on')"):
        c.key("Enter", False, 2.0)
    check("music: 已进入音乐页", c.ev("document.getElementById('appHost').classList.contains('on')"))

    def node():
        return c.ev("var d=document.getElementById('appFrame').contentDocument;var f=d.querySelector('.focus');"
                    "f?('g'+(f.dataset.row)+'_'+(f.dataset.col)):'none'")

    # 先回顶部 tab 行，再往下进货架
    c.key("Escape", True, 0.9)
    n0 = node()
    c.key("ArrowDown", True, 0.8)
    n1 = node()
    check("music: 下键进第一排货架", n1.startswith("g1_"), "%s -> %s" % (n0, n1))
    # 右移到第 2 列，再下：目标行更宽/更窄都应落第一项（crossRowFirst）
    c.key("ArrowRight", True, 0.5)
    n1b = node()
    c.key("ArrowDown", True, 0.9)
    n2 = node()
    check("music: 换行落目标行第一项（crossRowFirst）", n2.endswith("_0"),
          "%s -> %s" % (n1b, n2))
    FW = "document.getElementById('appFrame').contentWindow"
    tr = c.ev("JSON.stringify((%s.FSM.trace(1)||[]).slice(-1)[0]||{})" % FW)
    check("music: trace 带 page/lvl（main）", '"main"' in (tr or ""), tr)
    check("music: 节点带 lvl（tab 行=1 级）",
          c.ev("(function(){var ns=%s.FSM.nodes('music.grid');return ns.length>0 && ns[0].lvl===1})()" % FW))

    # 一直下到底，再按下 → blocked，位置不变
    for _ in range(12):
        c.key("ArrowDown", True, 0.25)
    bottom = node()
    c.key("ArrowDown", True, 0.6)
    after = node()
    check("music: 到底再按下不越界", bottom == after, "%s -> %s" % (bottom, after))
    tr2 = c.ev("JSON.stringify((%s.FSM.trace(1)||[]).slice(-1)[0]||{})" % FW)
    check("music: 边界记 blocked", "blocked" in (tr2 or ""), tr2)
    c.shot("14-grid-bottom")

    # 回顶部，验证上键语义（内容区 → tab 行）
    c.key("Escape", True, 0.9)
    check("music: 返回落顶部播放列表 tab",
          c.ev("var d=document.getElementById('appFrame').contentDocument;var f=d.querySelector('.focus');!!f&&f.id==='tab-plist'"))


# ============ 4. 滚动引擎（module_scroll_contract） ============
def test_scroll(c):
    section("ScrollEngine / §3（在音乐 iframe 内）")
    W = "document.getElementById('appFrame').contentWindow"
    D = "document.getElementById('appFrame').contentDocument"
    check("scroll: 模块已注册", c.ev("typeof %s.ScrollEngine==='object'" % W))
    check("scroll: forEl 同一元素返回同一实例",
          c.ev("(function(){var w=%s;var el=%s.getElementById('inner');return w.ScrollEngine.forEl(el)===w.ScrollEngine.forEl(el)})()" % (W, D)))
    check("scroll: registry 有实例", num(c, "%s.ScrollEngine.registry.size" % W) >= 1,
          c.ev("%s.ScrollEngine.registry.size" % W))
    c.ev("(function(){var w=%s;var s=w.ScrollEngine.forEl(%s.getElementById('inner'));s.jumpTo(0);s.setTarget(-240);return 1})()" % (W, D))
    time.sleep(1.6)
    check("scroll: 目标连续收敛（pos≈target）",
          abs(num(c, "%s.ScrollEngine.forEl(%s.getElementById('inner')).pos()" % (W, D)) -
              num(c, "%s.ScrollEngine.forEl(%s.getElementById('inner')).target()" % (W, D))) <= 1,
          c.ev("JSON.stringify([%s.ScrollEngine.forEl(%s.getElementById('inner')).pos(),%s.ScrollEngine.forEl(%s.getElementById('inner')).target()])" % (W, D, W, D)))
    check("scroll: 收敛后 moving=false", not c.ev("%s.ScrollEngine.forEl(%s.getElementById('inner')).moving()" % (W, D)))
    c.ev("(function(){var w=%s;w.ScrollEngine.forEl(%s.getElementById('inner')).jumpTo(-40);return 1})()" % (W, D))
    time.sleep(0.15)
    check("scroll: jumpTo 无动画直接落位", abs(num(c, "%s.ScrollEngine.forEl(%s.getElementById('inner')).pos()" % (W, D)) + 40) <= 1,
          c.ev("%s.ScrollEngine.forEl(%s.getElementById('inner')).pos()" % (W, D)))
    css = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "style.css"), encoding="utf-8").read()
    bad = [l for l in css.splitlines() if "transition" in l and "transform" in l and ("#inner" in l or ".row" in l)]
    check("scroll: style.css 里没有 #inner/.row 的 transform 过渡", not bad, bad[:2])


# ============ 5. HTTP 接口（module_music / module_shell） ============
def test_http(c):
    section("HTTP / §3")
    st, d = http("/json/ping")
    check("shell: GET /json/ping → ok", st == 200 and d.get("ok") is True, d)
    try:
        req = urllib.request.Request(API + "/json/alive")
        with urllib.request.urlopen(req, timeout=5) as r:
            ctype = r.headers.get("Content-Type", "")
            r.read(8)
        check("shell: GET /json/alive 是 text/event-stream", "text/event-stream" in ctype, ctype)
    except Exception as e:
        check("shell: GET /json/alive 是 text/event-stream", False, e)
    st, d = http("/json/minimize", "POST", {})
    check("shell: POST /json/minimize 返回 ok/state/via", st == 200 and {"ok", "state", "via"} <= set(d), d)
    st, d = http("/json/aerial/show", "POST", {})
    check("shell: POST /json/aerial/show 返回 ok/state/via", st == 200 and {"ok", "state", "via"} <= set(d), d)

    st, d = http("/json/now-playing")
    check("music: GET /json/now-playing 可读", st == 200 and isinstance(d, dict))
    st, d1 = http("/json/now-playing", "POST", {"name": "回归测试曲", "artist": "用例", "album": "契约"})
    check("music: POST /json/now-playing 写入", st == 200 and d1.get("ok") is True, d1)
    time.sleep(1.1)
    st, d2 = http("/json/now-playing", "POST", {"name": "回归测试曲2", "artist": "用例"})
    st, d3 = http("/json/now-playing")
    check("music: 记录按 at 取新的", d3.get("name") == "回归测试曲2" and (d3.get("at") or 0) > (d1.get("now", {}).get("at") or 0),
          d3)


# ============ 6. 桌面壳细节（module_shell_contract） ============
def test_shell(c):
    section("外壳细节 / §4")
    c.goto(BASE + "/", 5)
    check("home: 桌面光标可见（未进应用）", not c.ev("document.body.classList.contains('nocursor')"))
    c.key("Enter", False, 2.2)
    check("home: 进应用后 nocursor", c.ev("document.body.classList.contains('nocursor')"))
    check("home: 进应用后 iframe 里也是 nocursor",
          c.ev("document.getElementById('appFrame').contentDocument.body.classList.contains('nocursor')"))
    c.key("Escape", False, 1.4)
    check("home: 回桌面摘掉 nocursor", not c.ev("document.body.classList.contains('nocursor')"))
    prevented = c.ev("(function(){var e=new KeyboardEvent('keydown',{key:'F11',bubbles:true,cancelable:true});"
                     "document.dispatchEvent(e);return e.defaultPrevented})()")
    check("home: F11 被吃掉", prevented is True)


def main():
    c = CDP()
    c.goto(BASE + "/", 6)
    test_fsm_api(c)
    test_home_panels(c)
    c.key("Escape", False, 0.4)
    test_music_grid(c)
    test_scroll(c)
    test_http(c)
    test_shell(c)

    print("\n== 结果 ==")
    bad = [r for r in RESULT if not r[1]]
    print("通过 %d / %d" % (len(RESULT) - len(bad), len(RESULT)))
    if bad:
        for n, _, d in bad:
            print("  FAIL " + n + "  <- " + str(d)[:120])
    print("页面异常：%s" % ("无" if not ERRORS else len(ERRORS)))
    print("截图目录：" + SHOTS)
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
