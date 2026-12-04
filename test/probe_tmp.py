import time, json
from e2e_cdp import CDP, BASE, ERRORS
F = "document.getElementById('appFrame').contentDocument"
def fe(c, expr): return c.ev("(function(){var d=%s;%s})()" % (F, expr))
c = CDP(); c.goto(BASE + "/?probe=1", 5)
res = []
def rec(name, ok, detail=""):
    res.append((name, bool(ok), str(detail)[:120]))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  <- " + str(detail)[:120]))

c.key("Enter", False, 1.7)
rec("进音乐", c.ev("document.getElementById('appHost').classList.contains('on')"))

# A 搜索无结果
c.ev("var d=%s;d.querySelectorAll('#tabs .tab')[2].click();1" % F); time.sleep(0.6)
c.ev("var d=%s;d.getElementById('q').value='zzzzzz';d.getElementById('qgo').click();1" % F); time.sleep(2.0)
rec("搜索空结果有提示", fe(c, "return d.querySelector('#inner').innerText.trim().length>0"))
c.key("ArrowUp", True, 0.7)
rec("空结果上键回搜索 tab", fe(c, "var f=d.querySelector('.focus');return !!f&&f.dataset.tab==='2'"), fe(c,"var f=d.querySelector('.focus');return f?(f.className+'|'+(f.dataset.tab||f.id||'')):'none'"))
c.key("Escape", True, 0.6)
rec("搜索中返回关搜索", fe(c, "return !d.getElementById('searchWrap')||!d.getElementById('searchWrap').classList.contains('on')"))

# B 列表页开着时退出
c.key("Escape", True, 0.6)   # 回 tab 行
c.key("Enter", True, 0.9)    # 打开播放列表
rec("播放列表打开", fe(c, "return d.getElementById('pl').classList.contains('on')"))
# 直接按两次返回，第一次收列表，第二次应回主屏
c.key("Escape", True, 0.9)
rec("第一次返回收列表", fe(c, "return !d.getElementById('pl').classList.contains('on')"))
c.key("Escape", True, 1.2)
rec("第二次返回回主屏", not c.ev("document.getElementById('appHost').classList.contains('on')"),
    c.ev("document.getElementById('appHost').className"))

# C 连按两次返回（在 tab 上）是否会连退两次/误退桌面
time.sleep(0.6)
c.key("Enter", False, 1.7)
c.key("Escape", True, 0.5)
host1 = c.ev("document.getElementById('appHost').classList.contains('on')")
c.key("Escape", True, 0.35)
host2 = c.ev("document.getElementById('appHost').classList.contains('on')")
rec("连按返回不会一次退两层", host1 and not host2, "h1=%s h2=%s" % (host1, host2))

# D 资料库三层退
time.sleep(1.5)
c.key("Enter", False, 1.7)
c.key("ArrowLeft", True, 0.4); c.key("ArrowLeft", True, 0.4)
c.key("Enter", True, 1.0)
rec("资料库打开", fe(c, "return d.getElementById('library').classList.contains('on')"))
for i in range(3):
    c.key("Escape", True, 0.7)
rec("资料库三层退后仍在音乐里", c.ev("document.getElementById('appHost').classList.contains('on')"),
    c.ev("document.getElementById('appHost').className") + " lib=" + str(fe(c,"return d.getElementById('library').classList.contains('on')")))

# E 播放页
c.ev("var d=%s;var t=d.querySelector('#inner .trow');if(t)t.click();1" % F); time.sleep(1.6)
rec("点歌曲进播放页", fe(c, "return d.getElementById('p-view')?d.getElementById('p-view').classList.contains('on'):'no-el'"))
c.key("Escape", True, 0.9)
rec("播放页返回不退出音乐", c.ev("document.getElementById('appHost').classList.contains('on')"))

# F 主页编辑态里 Esc
if c.ev("document.getElementById('appHost').classList.contains('on')"):
    c.ev("(function(){var d=document;d.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));return 1})()")
    time.sleep(1.0)
c.ev("(function(){var d=document;d.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));return 1})()")
time.sleep(0.8)
c.ev("(function(){var d=document;d.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',bubbles:true,cancelable:true}));return 1})()")
time.sleep(0.3)
rec("长按进编辑态", c.ev("document.getElementById('tv').classList.contains('editing')"))
c.key("Escape", False, 0.5)
rec("Esc 退出编辑态", not c.ev("document.getElementById('tv').classList.contains('editing')"),
    c.ev("document.getElementById('tv').className"))

# G 双击 Home（还没有切换器，看看会不会卡）
c.ev("(function(){var d=document;['keydown','keyup'].forEach(function(t){d.dispatchEvent(new KeyboardEvent(t,{key:'Home',bubbles:true,cancelable:true}))});return 1})()")
time.sleep(0.3)
c.ev("(function(){var d=document;['keydown','keyup'].forEach(function(t){d.dispatchEvent(new KeyboardEvent(t,{key:'Home',bubbles:true,cancelable:true}))});return 1})()")
time.sleep(0.8)
rec("双击 Home 不卡死（旧行为应无反应）", c.ev("1+1") == 2, c.ev("document.body.className"))

print("\n失败 %d / %d" % (sum(1 for r in res if not r[1]), len(res)))
print("errs:", len(ERRORS))
for e in ERRORS[:3]: print("  !", e[:160])
