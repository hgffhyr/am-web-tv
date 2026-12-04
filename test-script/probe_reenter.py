import time
from e2e_cdp import CDP, BASE
c=CDP(); c.goto(BASE+"/?rq=1",5)
c.key("Enter",False,1.7)
print("in music:", c.ev("document.getElementById('appHost').classList.contains('on')"))
c.key("Escape",True,0.20)          # 退场中
c.key("Enter",False,1.0)           # 锁内重进 → 应排队
time.sleep(0.6)
print("queued re-enter ->", c.ev("document.getElementById('appHost').classList.contains('on')"))
