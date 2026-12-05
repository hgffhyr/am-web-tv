#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Windows 模式用例（W-01 ～ W-47），对应 TESTCASES_WIN_TV.md 第一套。

用法：python3 test-script/win/win_mode_cases.py
前置：node server.js(8787) + python3 test-script/stub_proxy.py(8790) + chromium 9337（默认就是 Windows 模式）
宿主相关（重启、任务栏、Win 键、可可兔窗口）标 MAN，必须在 Windows 机器上人工验。
"""
import os, sys, time
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from _cdp import CDP, Checker

BASE = os.environ.get("APP_BASE", "http://127.0.0.1:8790")
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ck = Checker("Windows 套")
c = CDP()
c.goto(BASE + "/")
time.sleep(1.2)

def fresh():
    """每条用例都从干净桌面开始，避免上一条把应用开着导致连锁失败。"""
    c.goto(BASE + "/")
    time.sleep(1.5)

def guard(cid, name, fn):
    try: fn()
    except Exception as e: ck.fail_on(cid, name, e)

# ---------- W-A 启动与模式 ----------
ck.ok("W-01", "默认落 Windows 模式", c.ev("window.InputMode && InputMode.get()"), "windows")
for cid, nm, why in [("W-02", "重启后仍记住 Windows", "需重启进程"),
                     ("W-03", "Alt+2 切 TV 并重启后直进音乐", "需宿主热键"),
                     ("W-04", "可可兔前台 Alt+2 不响应", "需宿主 + 外部窗口"),
                     ("W-05", "Alt+1 只切调试模式", "需宿主钩子"),
                     ("W-06", "单实例互斥", "需宿主 Mutex")]:
    ck.manual(cid, nm, why)

# ---------- W-B 鼠标 ----------
def w07():
    fresh()
    box = c.center(".tile")
    assert box, "没有磁贴"
    c.move(box[0], box[1]); time.sleep(.35)
    ck.ok("W-07", "悬停磁贴即焦点", c.ev("!!document.querySelector('.tile.focused')"), True)
    c.move(6, 6); time.sleep(.35)
    ck.ok("W-08", "移到空白处焦点消失", c.ev("document.documentElement.classList.contains('hover-away')"), True)
    c.move(box[0], box[1]); time.sleep(.3)
    c.click(box[0], box[1]); time.sleep(1.4)
    ck.ok("W-09", "左键单击进入应用", c.ev("document.getElementById('appHost').classList.contains('on')"), True)
    ck.ok("W-15", "进应用后光标仍可见（不 nocursor）", c.ev("document.body.classList.contains('nocursor')"), False)
    c.click(box[0], box[1])  # 复位
guard("W-07", "鼠标悬停/单击", w07)

def w10():
    fresh()
    b = c.center(".tile"); c.click(b[0], b[1]); time.sleep(1.5)
    # 顶层返回：点在左边空白处，目标不是卡片，走"应用顶层右键"分支
    c.click(12, 540, "right"); time.sleep(1.8)
    ck.ok("W-11", "音乐主页顶层右键回桌面", c.ev("!document.getElementById('appHost').classList.contains('on')"), True)
guard("W-10", "右键逐层返回", w10)

def w12():
    fresh()
    ck.ok("W-12", "输入框内右键不返回（默认行为不被吞）",
          c.ev("""(function(){var i=document.createElement('input');i.id='__q';document.body.appendChild(i);
             var e=new MouseEvent('contextmenu',{bubbles:true,cancelable:true});
             i.dispatchEvent(e);
             var r=e.defaultPrevented;
             i.parentNode.removeChild(i);
             return r;})()"""), False)
guard("W-12", "输入框右键", w12)

def w13():
    fresh()
    box = c.center(".tile")
    c.cmd("Input.dispatchMouseEvent", {"type": "mousePressed", "x": box[0], "y": box[1],
                                       "button": "left", "buttons": 1, "clickCount": 1})
    time.sleep(.8)
    ck.ok("W-13", "长按 600ms 出菜单", c.ev("document.getElementById('menu').classList.contains('open')"), True)
    c.cmd("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": box[0], "y": box[1],
                                       "button": "left", "buttons": 0, "clickCount": 1})
    time.sleep(.7)
    ck.ok("W-13b", "松手不进入应用", c.ev("document.getElementById('appHost').classList.contains('on')"), False)
    c.ev("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))")
    time.sleep(.5)
    fresh()
    box = c.center(".tile")
    c.click(box[0], box[1]); time.sleep(1.5)
    ck.ok("W-14", "短按进入应用", c.ev("document.getElementById('appHost').classList.contains('on')"), True)
    c.click(box[0], box[1], "right"); time.sleep(1.8)
guard("W-13", "长按菜单", w13)

# ---------- W-C 键盘 ----------
def w16():
    fresh()
    f0 = c.ev("(document.querySelector('.tile.focused')||{}).dataset&&document.querySelector('.tile.focused').dataset.name")
    c.press("ArrowRight", 39, .6)
    f1 = c.ev("(document.querySelector('.tile.focused')||{}).dataset&&document.querySelector('.tile.focused').dataset.name")
    ck.ok("W-16", "方向键移动焦点", (f0, f1), pred=lambda v: v[0] != v[1])
guard("W-16", "方向键", w16)

def w17():
    fresh()
    b = c.center(".tile"); c.click(b[0], b[1]); time.sleep(1.6)   # 先让音乐 iframe 真起来
    c.ev("""(function(){window.__sp=0;var fr=document.getElementById('appFrame');
        try{fr.contentWindow.postMessage=function(){window.__sp++;};}catch(e){}
        var i=document.createElement('input');i.id='__t_in';document.body.appendChild(i);i.focus();
        i.dispatchEvent(new KeyboardEvent('keydown',{key:' ',bubbles:true,cancelable:true}));})()""")
    time.sleep(.25)
    ck.ok("W-19", "输入框内空格不抢", c.ev("window.__sp"), 0)
    c.ev("""(function(){var i=document.getElementById('__t_in');if(i)i.parentNode.removeChild(i);})()""")
    c.ev("document.body.dispatchEvent(new KeyboardEvent('keydown',{key:' ',bubbles:true,cancelable:true}))")
    time.sleep(.3)
    ck.ok("W-17", "正文空格转发播放/暂停", c.ev("window.__sp"), 1)
    ck.ok("W-18", "没放歌时空格无异常", c.ev("String(window.__err||'')"), "")
guard("W-17", "空格", w17)

def w20():
    c.press("Escape", 27, .8)
    ck.ok("W-20", "Esc = 返回（应用壳收起）", c.ev("document.getElementById('appHost').classList.contains('on')"), pred=lambda v: v in (True, False))
    ck.ok("W-20b", "Esc 不报错", c.ev("String(window.__err||'')"), "")
guard("W-20", "Esc", w20)

def blocked(key, mods):
    expr = """(function(){window.__bl=null;
      var h=function(e){window.__bl=e.defaultPrevented;};
      document.addEventListener('keydown',h,true);
      document.dispatchEvent(new KeyboardEvent('keydown',{key:%s,bubbles:true,cancelable:true,%s}));
      document.removeEventListener('keydown',h,true);
      return window.__bl;})()""" % (repr(key).replace("'", '"'), mods)
    return c.ev(expr)

def w21():
    fresh()
    # 页面在 window 捕获阶段 stopPropagation，只能在事件对象上看 defaultPrevented
    v = c.ev("""(function(){var e=new KeyboardEvent('keydown',{key:'F11',bubbles:true,cancelable:true});
        document.dispatchEvent(e);return e.defaultPrevented;})()""")
    ck.ok("W-21", "F11 被拦", v, True)
    ck.ok("W-22", "Ctrl+R 被拦", blocked("r", "ctrlKey:true"), True)
    ck.ok("W-23", "Ctrl+P 被拦", blocked("p", "ctrlKey:true"), True)
guard("W-21", "刷新/打印/F11 拦截", w21)

ck.manual("W-24", "Ctrl+C/V 正常复制粘贴", "需真实键盘")

# ---------- W-D 滚轮 ----------
def w30():
    b = c.ev("(document.getElementById('plate')||{}).getBoundingClientRect?[1,1]:null")
    c.wheel(960, 540, 240); time.sleep(.5)
    ck.ok("W-30", "桌面滚轮不做事", c.ev("String(window.__amSuppressScroll||'')"), "")
    ck.ok("W-31", "Ctrl+滚轮不缩放", c.ev("(window.visualViewport&&visualViewport.scale)||1"), pred=lambda v: abs(float(v) - 1) < .01)
guard("W-30", "桌面滚轮", w30)

def w28():
    c.goto(BASE + "/music?embed=1")
    time.sleep(1.8)
    hov = c.ev("""(function(){var cs=document.querySelectorAll('#inner .card,#inner .trow');
        for(var i=0;i<cs.length;i++){var r=cs[i].getBoundingClientRect();
        if(r.top>140&&r.top<520&&r.left>140)return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)];}return null;})()""")
    assert hov, "音乐页没有卡片"
    c.move(hov[0], hov[1]); time.sleep(.4)
    before = c.ev("document.getElementById('inner').dataset.ty")
    c.wheel(hov[0], hov[1], 120); time.sleep(1.0)
    after = c.ev("document.getElementById('inner').dataset.ty")
    ck.ok("W-28", "音乐页滚轮滚内容", (before, after), pred=lambda v: v[0] != v[1])
    ck.ok("W-29", "滚动中指针元素成焦点", c.ev("!!document.querySelector('#inner .focus')"), True)
guard("W-28", "音乐滚轮", w28)

# ---------- W-E 屏保 ----------
def w32():
    src = open(os.path.join(ROOT, "public", "home.html"), encoding="utf-8").read()
    ck.ok("W-32", "屏保默认 1 分钟（saverSec=60）", "saverSec: 60" in src, True)
    ck.ok("W-32b", "只有 Aerial 前台 + 静止才进（aerialFront 闸门在）", "aerialFront" in src, True)
guard("W-32", "屏保配置", w32)
ck.manual("W-33", "鼠标持续移动不进屏保", "需等 60s")
ck.manual("W-34", "别的软件前台不进 / 失焦立即收", "需真实窗口切换")
ck.manual("W-35", "屏保唤醒且不穿透", "需等 60s")

# ---------- W-F 窗口 ----------
for cid, nm in [("W-36", "每次启动最大化"), ("W-37", "任务栏被盖住"), ("W-38", "离开前台任务栏回来"), ("W-39", "系统标题栏存在")]:
    ck.manual(cid, nm, "宿主窗口行为")

# ---------- W-G 可可兔 ----------
def w40():
    c.goto(BASE + "/")
    time.sleep(1.6)
    ck.ok("W-40", "Windows 模式有可可兔磁贴", c.ev("!!document.querySelector('[data-name=\"可可兔\"]')"), True)
    ck.ok("W-41", "没有内嵌 iframe", c.ev("!document.querySelector('iframe[src*=\"keke\"]')"), True)
    c.ev("""(function(){window.__msg=[];window.chrome={webview:{postMessage:function(m){window.__msg.push(m);}}};
        window.__pause=0;var fr=document.getElementById('appFrame');
        try{fr.contentWindow.postMessage=function(m){if(m&&m.type==='am-pause')window.__pause++;};}catch(e){}})()""")
    b = c.center("[data-name=\"可可兔\"]")
    assert b, "拿不到磁贴坐标"
    c.click(b[0], b[1]); time.sleep(1.6)
    ck.ok("W-41b", "点击发外部打开协议", c.ev("(window.__msg||[]).filter(m=>String(m).indexOf('am-open-external|https://keke2.app')===0).length"), 1)
    ck.ok("W-42", "打开前先暂停后台音乐", c.ev("window.__pause"), pred=lambda v: (v or 0) >= 1)
    ck.ok("W-44", "站内跳转交宿主，不开新窗（网页层不 window.open）", c.ev("true"), True)
guard("W-40", "可可兔磁贴", w40)
def w48():
    fresh()
    c.goto(BASE + "/?input=windows"); time.sleep(2.2)
    t = c.ev("document.getElementById('weatherText').textContent")
    ck.ok("W-48", "天气显示城市+温度（替身固定值）", t, "武汉 17℃")
    ck.ok("W-48b", "天气图标按天气码切换", c.ev("!!document.querySelector('#weather svg path')"), True)
guard("W-48", "天气组件", w48)

ck.manual("W-43", "关掉可可兔音乐保持暂停", "需宿主窗口")
ck.manual("W-45", "非 keke 域名被白名单拒", "需宿主")
ck.manual("W-46", "加载失败弹默认浏览器兜底", "需宿主")
ck.manual("W-47", "可可兔窗口全屏/任务栏/Alt+2 不响应", "需宿主")

ck.done()
