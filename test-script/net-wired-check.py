#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""网络总状态：Wi-Fi/有线任一路连接即显示已连接。"""
import os, sys, time
os.environ.setdefault("CDP_PORT", "9222")
os.environ.setdefault("APP_BASE", "http://127.0.0.1:8787")
from e2e_cdp import CDP, BASE, ERRORS, RESULT, check

c = CDP()
c.cmd("Page.bringToFront")
c.goto(BASE + "/", 2.5)

st = c.ev("fetch('/json/net/status').then(r=>r.json())")
w = (st or {}).get("wifi") or {}
e = (st or {}).get("ethernet") or {}
wifi_on = str(w.get("state") or "").startswith("connected")
expect_on = wifi_on or bool(e.get("connected"))
if e.get("connected"):
    expect_sub = "已连接到 有线网络 · " + (e.get("name") or "以太网")
elif wifi_on and w.get("ssid"):
    expect_sub = "已连接到 " + w.get("ssid")
else:
    expect_sub = "未连接"

check("api: 返回有线状态", isinstance((st or {}).get("ethernet"), dict), e)
c.ev("openView('network','网络');1")
time.sleep(2.5)
check("network: 左栏改为 Wi-Fi/有线", c.ev("document.querySelector('.railItem[data-sec=wifi] span').textContent==='Wi-Fi/有线'"))
check("network: 任一路连接即显示已连接", c.ev("document.getElementById('headSub').textContent") == expect_sub,
      "%r (wifi=%s eth=%s)" % (c.ev("document.getElementById('headSub').textContent"), w.get("state"), e.get("connected")))
check("network: 左栏角标已连", c.ev("document.getElementById('railWifi').textContent") == ("已连" if expect_on else ""))
if e.get("connected"):
    first = c.ev("(function(){var c=document.querySelector('#list .card');return c?{name:(c.querySelector('.nm')||{}).textContent,eth:!!c.querySelector('.ethIcon'),pill:!!c.querySelector('.pill')}:null})()")
    check("network: 有线硬件接口置顶", bool(first) and first.get("name") == (e.get("name") or "以太网") and first.get("eth") and first.get("pill"), first)
c.shot("net-wired-status")

# 详情里也要能看到有线这一路，而不是只显示无线网卡
c.ev("(function(){var r=document.querySelector('.railItem[data-sec=info]');r.click();return 1})()")
time.sleep(0.5)
check("detail: 有无线路由/有线两路状态",
      c.ev("(function(){var t=document.querySelector('#list .kv');return !!t&&t.innerText.indexOf('Wi-Fi 状态')>=0&&t.innerText.indexOf('有线网络')>=0})()"))
c.shot("net-wired-detail")

print("\n页面异常：%d" % len(ERRORS))
for x in ERRORS[:5]:
    print("  " + x)
bad = [r for r in RESULT if not r[1]]
sys.exit(1 if bad or ERRORS else 0)
