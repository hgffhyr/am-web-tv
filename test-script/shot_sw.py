import time
from e2e_cdp import CDP, BASE, ERRORS
c=CDP(); c.goto(BASE+"/?sw=1",5)
# 开一次音乐，让"运行中"至少有它
c.key("Enter", False, 1.5)
print("host on:", c.ev("document.getElementById('appHost').classList.contains('on')"))
# 长按 Home
c.ev("(function(){var d=document;d.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true,cancelable:true}));return 1})()")
time.sleep(0.9)
print("switcher:", c.ev("document.getElementById('switcher').classList.contains('on')"),
      "cards:", c.ev("document.querySelectorAll('#swRow .swCard').length"),
      "idx:", c.ev("String(swIdx)"))
c.shot("home-21-switcher")
# 返回关闭
c.ev("(function(){var d=document;d.dispatchEvent(new KeyboardEvent('keyup',{key:'Home',bubbles:true}));return 1})()")
c.key("Escape", False, 0.5)
print("after esc switcher:", c.ev("document.getElementById('switcher').classList.contains('on')"),
      "host still on:", c.ev("document.getElementById('appHost').classList.contains('on')"),
      "errs:", len(ERRORS))
