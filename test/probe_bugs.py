import time, json
from e2e_cdp import CDP, BASE, ERRORS

def j(c, js):
    return c.ev(js)

c = CDP()
out = {}

# ---------- B1: 单行模式放 10 个 App 会不会折行 ----------
c.goto(BASE + "/?b=1", 5)
j(c, """(function(){
  for (var i=1;i<=6;i++) apps.push({name:'测试'+i, color:['#333','#111'], icon:'wifi'});
  build(); layout(); return 1;})()""")
time.sleep(0.6)
out["B1"] = {
  "plate_rows": j(c,"document.querySelectorAll('#plateRow .row').length"),
  "plate_tiles": j(c,"document.querySelectorAll('#plateRow .tile').length"),
  "grid_rows": j(c,"document.querySelectorAll('#grid .row').length"),
  "grid_tiles": j(c,"document.querySelectorAll('#grid .tile').length"),
  "tv_gridmode": j(c,"document.getElementById('tv').classList.contains('gridmode')"),
}
c.shot("bug-b1-many-apps")

# ---------- B2: 快速连按两次 Esc 退出 ----------
c.goto(BASE + "/?b=2", 5)
c.key("Enter", False, 1.6)
c.key("Escape", True, 0.25)
c.key("Escape", True, 0.25)
time.sleep(0.6)
out["B2"] = {
  "host_on": j(c,"document.getElementById('appHost').classList.contains('on')"),
  "stage_class": j(c,"document.getElementById('appFrame').contentDocument.getElementById('stage').className"),
  "focused_desk": j(c,"(document.querySelector('.tile.focused')||{dataset:{}}).dataset.name"),
}
c.shot("bug-b2-double-esc")

# ---------- B3: 退出后立刻按 Enter 能不能重进 ----------
c.goto(BASE + "/?b=3", 5)
c.key("Enter", False, 1.6)
c.key("Escape", True, 0.20)   # 退场锁 300ms 内
time.sleep(0.15)
c.key("Enter", False, 1.0)
out["B3"] = {"host_on_after_quick_reenter": j(c,"document.getElementById('appHost').classList.contains('on')")}
time.sleep(0.6)
c.key("Enter", False, 1.2)
out["B3"]["host_on_retry"] = j(c,"document.getElementById('appHost').classList.contains('on')")

# ---------- B4: 编辑态按 Esc 是否退出编辑（tvOS 应保持，直到再按返回）----------
c.goto(BASE + "/?b=4", 5)
c.ev("(function(){var d=document;d.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));return 1})()")
time.sleep(0.85)
c.ev("(function(){var d=document;d.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',bubbles:true,cancelable:true}));return 1})()")
time.sleep(0.2)
out["B4_before"] = {"editing": j(c,"document.getElementById('tv').classList.contains('editing')"),
                    "menu": j(c,"document.getElementById('menu').classList.contains('open')")}
c.key("Escape", False, 0.5)
out["B4_after_esc"] = {"editing": j(c,"document.getElementById('tv').classList.contains('editing')"),
                       "menu": j(c,"document.getElementById('menu').classList.contains('open')")}

# ---------- B5: 移动模式按返回后抖动是否停、顺序是否恢复 ----------
c.key("Enter", False, 0.25)   # 长按再开菜单
c.goto(BASE + "/?b=5", 5)
c.ev("(function(){var d=document;d.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));return 1})()")
time.sleep(0.85)
c.ev("(function(){var d=document;d.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',bubbles:true,cancelable:true}));return 1})()")
time.sleep(0.2)
c.key("Enter", False, 0.35)            # 移动
c.key("ArrowRight", False, 0.5)        # 换位
c.key("Escape", False, 0.5)            # 取消
out["B5"] = {
  "editing": j(c,"document.getElementById('tv').classList.contains('editing')"),
  "moveMode": j(c,"String(moveMode)"),
  "order": j(c,"[...document.querySelectorAll('#plateRow .tile')].map(t=>t.dataset.name).join(',')"),
  "focus": j(c,"(document.querySelector('.tile.focused')||{dataset:{}}).dataset.name"),
  "hero": j(c,"document.getElementById('hTitle').textContent"),
}

# ---------- B6: 音乐里连按两次 Esc（列表页 → 收列表 → 直接退）----------
c.goto(BASE + "/?b=6", 5)
c.key("Enter", False, 1.7)
c.key("Enter", True, 1.0)    # 打开播放列表
out["B6_pl"] = j(c,"document.getElementById('appFrame').contentDocument.getElementById('pl').classList.contains('on')")
c.key("Escape", True, 0.25)
c.key("Escape", True, 0.25)
time.sleep(0.8)
out["B6"] = {
  "host_on": j(c,"document.getElementById('appHost').classList.contains('on')"),
  "pl_on": j(c,"document.getElementById('appFrame').contentDocument.getElementById('pl').classList.contains('on')"),
}

print(json.dumps(out, ensure_ascii=False, indent=2))
print("ERRORS:", len(ERRORS))
for e in ERRORS[:5]: print("  !", e[:160])
