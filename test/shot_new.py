import time
from e2e_cdp import CDP, BASE
c = CDP(); c.goto(BASE + "/?new=1", 5)
print("tiles one row:", c.ev("document.querySelectorAll('#plateRow .row').length"), 
      c.ev("document.querySelectorAll('#plateRow .tile').length"),
      "grid:", c.ev("document.querySelectorAll('#grid .tile').length"))
c.shot("home-15-single-row")
# 长按 Enter → 抖动 + 菜单
c.ev("(function(){var d=document;d.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));return 1})()")
time.sleep(0.85)
print("editing:", c.ev("document.getElementById('tv').classList.contains('editing')"),
      "menu:", c.ev("document.getElementById('menu').classList.contains('open')"))
c.shot("home-16-jiggle")
c.ev("(function(){var d=document;d.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',bubbles:true,cancelable:true}));return 1})()")
time.sleep(0.2)
c.key("Escape", False, 0.5)
print("after esc editing:", c.ev("document.getElementById('tv').classList.contains('editing')"),
      "menu:", c.ev("document.getElementById('menu').classList.contains('open')"))
# 按 Enter 开音乐，抓推入中间帧与打开后
c.ev("(function(){var d=document;d.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));d.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',bubbles:true,cancelable:true}));return 1})()")
time.sleep(0.13)
c.shot("home-17-push")
time.sleep(1.2)
print("host on:", c.ev("document.getElementById('appHost').classList.contains('on')"))
c.shot("home-18-open")
