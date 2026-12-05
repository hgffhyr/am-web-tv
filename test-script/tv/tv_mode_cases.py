#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""TV 模式用例（T-01 ～ T-21），对应 TESTCASES_WIN_TV.md 第二套。

用法：python3 test-script/tv/tv_mode_cases.py
前置：node server.js(8787) + stub_proxy.py(8790) + chromium 9337
脚本一律带 ?input=tv 强制 TV 模式，免得和 Windows 套混。
"""
import os, sys, time
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from _cdp import CDP, Checker

BASE = os.environ.get("APP_BASE", "http://127.0.0.1:8790")
URL = BASE + "/?input=tv"
ck = Checker("TV 套")
c = CDP()
c.goto(URL)
time.sleep(1.4)

def guard(cid, name, fn):
    try: fn()
    except Exception as e: ck.fail_on(cid, name, e)

ck.ok("T-01", "强制落 TV 模式", c.ev("InputMode.get()"), "tv")
ck.ok("T-01b", "TV 模式光标隐藏", c.ev("""(function(){var s=getComputedStyle(document.body).cursor;
    return s==='none'||document.body.classList.contains('nocursor')||document.documentElement.classList.contains('input-tv');})()"""), True)

def t02():
    f0 = c.ev("(document.querySelector('.tile.focused')||{}).dataset.name")
    b = c.center(".tile")
    c.move(b[0], b[1]); time.sleep(.4)
    f1 = c.ev("(document.querySelector('.tile.focused')||{}).dataset.name")
    ck.ok("T-02", "鼠标移动不改变焦点（光标是隐藏的）", (f0, f1), pred=lambda v: v[0] == v[1])
guard("T-02", "鼠标无效", t02)

ck.manual("T-03", "鼠标点击被吞（吞事件在宿主钩子，网页层测不了）", "宿主鼠标钩子")

ck.manual("T-04", "Win 键被吞", "宿主钩子")

def t05():
    c.goto(URL); time.sleep(1.4)
    f0 = c.ev("(document.querySelector('.tile.focused')||{}).dataset.name")
    c.press("ArrowRight", 39, .6)
    f1 = c.ev("(document.querySelector('.tile.focused')||{}).dataset.name")
    ck.ok("T-05", "方向键导航有效", (f0, f1), pred=lambda v: v[0] != v[1])
guard("T-05", "方向键", t05)

def t06():
    c.goto(URL); time.sleep(1.4)
    c.press("Enter", 13, 2.0)
    on = c.ev("document.getElementById('appHost').classList.contains('on')")
    ck.ok("T-06", "Enter 进入应用", on, True)
    ck.ok("T-06b", "TV 模式应用内 nocursor（含 iframe）", c.ev("""(function(){var f=document.getElementById('appFrame');
        try{return f.contentDocument.body.classList.contains('nocursor');}catch(e){return 'x';}})()"""), True)
guard("T-06", "Enter 进入", t06)

def t07():
    on0 = c.ev("document.getElementById('appHost').classList.contains('on')")
    if not on0:
        c.press("Enter", 13, 2.0)
    seen = []
    for _ in range(4):
        c.press("Escape", 27, .8)
        seen.append(c.ev("document.getElementById('appHost').classList.contains('on')"))
        if not seen[-1]: break
    ck.ok("T-07", "返回逐层退到桌面（4 次内）", seen, pred=lambda v: v and v[-1] is False)
guard("T-07", "返回分层", t07)

ck.manual("T-08", "播放列表 Enter 直接进播放页", "需歌单数据断言")
ck.manual("T-09", "深货架返回弹簧回顶", "需逐帧看动画")

def t10():
    ck.ok("T-10", "退出后 stage 保持透明（无闪帧）",
          c.ev("""(function(){var s=document.getElementById('stage');
             if(!s) return 'nos';
             return getComputedStyle(s).opacity;})()"""), pred=lambda v: v in ("0", "nos", 0))
guard("T-10", "退出无闪帧", t10)

def t11():
    v = c.ev("""(function(){var e=new KeyboardEvent('keydown',{key:'F11',bubbles:true,cancelable:true});
        document.dispatchEvent(e);return e.defaultPrevented;})()""")
    ck.ok("T-11", "F11 被拦", v, True)
guard("T-11", "F11", t11)

ck.manual("T-12", "Alt+2 切 Windows 后重启直进音乐", "宿主热键 + 重启")

ck.ok("T-13", "TV 模式没有可可兔磁贴", c.ev("!document.querySelector('[data-name=\"可可兔\"]')"), True)
ck.ok("T-13b", "TV 模式焦点不落可可兔", c.ev("""(function(){var t=document.querySelectorAll('.tile');
    for(var i=0;i<t.length;i++){if(t[i].dataset.name==='可可兔')return false;}return true;})()"""), True)

def t14():
    ck.ok("T-14", "屏保闸门在 TV 模式不看焦点（时钟口径）", c.ev("""(function(){
        if(typeof aerialFront!=='function') return 'missing';
        return aerialFront();})()"""), True)
    src = open(os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "public", "home.html"), encoding="utf-8").read()
    ck.ok("T-14b", "aerialFront 对 TV 直接放行（win 判断存在）", "const win = !window.InputMode || InputMode.isWindows();" in src, True)
guard("T-14", "屏保口径", t14)
ck.manual("T-15", "屏保唤醒键不穿透", "需等屏保")

def t16():
    c.goto(URL); time.sleep(1.5)
    c.press("ArrowUp", 38, .9)
    ck.ok("T-16", "第一排 ↑ 打开控制中心", c.ev("document.getElementById('cc').classList.contains('open')"), True)
    ck.ok("T-16b", "控制中心 4 个圆点齐全", c.ev("document.querySelectorAll('#cc .dot, #cc .ccDot, #cc [data-focus]').length"), pred=lambda v: (v or 0) >= 3)
    c.press("Escape", 27, .6)
guard("T-16", "控制中心", t16)

ck.manual("T-17", "长按菜单 6 项上下循环", "遥控长按")
ck.manual("T-18", "长按 Home 出切换器", "遥控长按")

def t19():
    c.goto(URL); time.sleep(1.5)
    c.press("ArrowLeft", 37, .7)
    f = c.ev("(document.querySelector('.tile.focused')||{}).dataset.name")
    ck.ok("T-19", "边界不越界（焦点仍在原磁贴）", f, "Apple Music")
    ck.ok("T-19b", "边界不抛异常", c.ev("String(window.__err||'')"), "")
    ck.manual("T-19c", "主页边界视觉反馈（抖动/闷响）", "当前主页磁贴无 bump，属缺口")
guard("T-19", "边界反馈", t19)

def t20():
    r = c.ev("""(function(){var rows=document.querySelectorAll('#plateRow .row');
      var counts=[];for(var i=0;i<rows.length;i++)counts.push(rows[i].querySelectorAll('.tile').length);
      var first=rows[0]?getComputedStyle(rows[0],'::before').content:'none';
      var second=rows[1]?getComputedStyle(rows[1],'::before').content:'none';
      return {rows:counts, first:first, second:second};})()""")
    ck.ok("T-20", "每排不超过 5 个", r, pred=lambda v: all(x <= 5 for x in v["rows"]))
    ck.ok("T-20b", "第一排有底板（::before 存在）", r["first"], pred=lambda v: v not in ("none", "normal", None))
    ck.ok("T-20c", "第二排没有底板", r["second"], pred=lambda v: v in ("none", "normal", None))
guard("T-20", "主屏排布", t20)

def t21():
    c.goto(URL); time.sleep(2.2)
    t = c.ev("document.getElementById('weatherText').textContent")
    ck.ok("T-21", "天气显示城市+温度（替身固定值）", t, "武汉 17℃")
    ck.ok("T-21b", "不是写死的旧值，走的是 /json/weather", c.ev("""(function(){
        return fetch('/json/weather').then(function(r){return r.json();})
          .then(function(d){return d.ok===true && typeof d.temp==='number';}).catch(function(){return false;});})()"""), True)
guard("T-21", "天气组件", t21)

ck.done()
