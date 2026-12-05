#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""进 Apple Music 每次启动动画 + 回 Windows 启动动画回归。

前置：node server.js (8787) + AM-TV.exe/Edge CDP 9222 已打开。
不实际收窗：点 Windows 桌面磁贴前把 fetch('/json/minimize') 换成计数器，只验遮罩和调用。
"""
import os, sys, time
os.environ.setdefault("CDP_PORT", "9222")
os.environ.setdefault("APP_BASE", "http://127.0.0.1:8787")
from e2e_cdp import CDP, BASE, ERRORS, RESULT, check

c = CDP()
c.cmd("Page.bringToFront")
c.goto(BASE + "/", 2.2)

check("home: 启动遮罩元素齐全",
      c.ev("!!document.querySelector('#musicBoot .mbBar i') && document.querySelectorAll('#winBoot .wbLogo i').length===4"))

# 第一次进音乐：动画开始、进度条在走、完整保留约 2.2s 后淡出
t0 = time.time()
c.ev("openMusic();1")
time.sleep(0.3)
check("music: 首次进入启动屏 on", c.ev("document.getElementById('musicBoot').classList.contains('on')"))
check("music: 进度条已开始走",
      c.ev("(function(){var b=document.querySelector('#musicBoot .mbBar i');return b.getBoundingClientRect().width>2})()"))
time.sleep(0.5)
c.shot("music-boot-progress")
check("music: 0.8s 仍在启动屏",
      c.ev("document.getElementById('musicBoot').classList.contains('on')"))
time.sleep(1.0)
check("music: 1.8s 仍在启动屏",
      c.ev("document.getElementById('musicBoot').classList.contains('on')"))
time.sleep(1.1)
elapsed = time.time() - t0
check("music: 启动屏已移除", c.ev("!document.getElementById('musicBoot').classList.contains('on')"))
check("music: 总时长与 TV 同档（2.4–3.3s）", 2.4 <= elapsed <= 3.3, "%.2fs" % elapsed)
check("music: 启动后应用壳可见", c.ev("document.getElementById('appHost').classList.contains('on')"))

# 回桌面再进：必须重新播，不能沿用上一次的完整进度
c.ev("backHome();1")
time.sleep(1.1)
c.ev("openMusic();1")
time.sleep(0.15)
check("music: 驻留后重进重新 on", c.ev("document.getElementById('musicBoot').classList.contains('on')"))
check("music: 重进进度条从 0 重新走",
      c.ev("(function(){var b=document.querySelector('#musicBoot .mbBar i');var w=b.getBoundingClientRect().width,p=b.parentNode.getBoundingClientRect().width;return w>0&&w<p*0.6})()"))
time.sleep(0.65)
c.shot("music-boot-reenter")
time.sleep(2.2)
check("music: 重进启动屏也会移除", c.ev("!document.getElementById('musicBoot').classList.contains('on')"))

# 回 Windows：点磁贴先出 #winBoot，动画走完才请求 /json/minimize
c.ev("backHome();1")
time.sleep(1.0)
c.ev("""(function(){
  window.__minCalled=0; window.__origFetch=window.fetch;
  window.fetch=function(u,o){
    if(String(u).indexOf('/json/minimize')>=0){
      window.__minCalled++;
      return Promise.resolve({ok:true,json:function(){return Promise.resolve({ok:true,state:'minimized'})}});
    }
    return window.__origFetch(u,o);
  };
  return 1;
})()""")
c.ev("openApp('Windows 桌面');1")
time.sleep(0.3)
check("windows: 回桌面前启动屏 on", c.ev("document.getElementById('winBoot').classList.contains('on')"))
check("windows: 进度条已开始走",
      c.ev("(function(){var b=document.querySelector('#winBoot .wbBar i');return b.getBoundingClientRect().width>2})()"))
time.sleep(0.5)
c.shot("win-boot-progress")
time.sleep(1.0)
check("windows: 1.8s 仍未请求收窗", c.ev("window.__minCalled===0"))
time.sleep(1.1)
check("windows: 动画结束后隐藏遮罩", c.ev("!document.getElementById('winBoot').classList.contains('on')"))
check("windows: 只请求一次 /json/minimize", c.ev("window.__minCalled===1"))
c.ev("window.fetch=window.__origFetch; delete window.__origFetch; 1")

print("\n页面异常：%d" % len(ERRORS))
for e in ERRORS[:5]:
    print("  " + e)
c.shot("boot-animation-final")
print("截图目录：" + os.path.join(os.path.dirname(os.path.abspath(__file__)), "shots"))
bad = [r for r in RESULT if not r[1]]
sys.exit(1 if bad or ERRORS else 0)
