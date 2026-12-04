import time
from e2e_cdp import CDP, BASE
c=CDP(); c.goto(BASE+"/?swap=1",5)
# 1) 进入 → 退出：抓反向缩回中间帧
c.key("Enter", False, 1.3)
print("host on:", c.ev("document.getElementById('appHost').classList.contains('on')"))
c.key("Escape", False, 0.10)
print("leaving:", c.ev("document.getElementById('appHost').className"),
      "returning:", c.ev("!!document.querySelector('.tile.returning')"))
c.shot("home-19-return")
time.sleep(0.6)
print("host off:", not c.ev("document.getElementById('appHost').classList.contains('on')"))
# 2) 长按 → 编辑态 → 移动（菜单第一项）→ 右移，抓补间帧
c.ev("(function(){var d=document;d.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));return 1})()")
time.sleep(0.8)
c.ev("(function(){var d=document;d.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',bubbles:true,cancelable:true}));return 1})()")
time.sleep(0.25)
print("editing:", c.ev("document.getElementById('tv').classList.contains('editing')"),
      "menu:", c.ev("document.getElementById('menu').classList.contains('open')"))
c.key("Enter", False, 0.35)       # 第一项 = 移动
print("moveMode:", c.ev("String(moveMode)"))
c.key("ArrowRight", False, 0.08)  # 换位，抓动画中
c.shot("home-20-swap")
print("anims:", c.ev("document.getAnimations().length"),
      "order:", c.ev("[...document.querySelectorAll('#plateRow .tile')].map(t=>t.dataset.name).join(',')"))
time.sleep(0.5)
c.key("Enter", False, 0.4)        # 放下
print("editing after drop:", c.ev("document.getElementById('tv').classList.contains('editing')"))
