import time
from e2e_cdp import CDP, BASE
F="var d=document.getElementById('appFrame').contentDocument;"
c=CDP(); c.goto(BASE+"/?sp=1",5)
c.key("Enter",False,1.7)
c.key("ArrowUp",True,0.4); c.key("ArrowLeft",True,0.35)
print("tab focus:", c.ev(F+"(function(){var f=d.querySelector('.focus');return f?f.className+':'+(f.dataset.tab||''):'none'})()"))
c.key("Enter",True,0.7)
print("page on:", c.ev(F+"d.getElementById('s-page').classList.contains('on')"))
print("input focused:", c.ev(F+"d.activeElement&&d.activeElement.id"))
print("bar focus:", c.ev(F+"d.getElementById('sp-bar').classList.contains('focus')"))
c.ev(F+"d.getElementById('s-q').value='测试'")
c.ev(F+"d.getElementById('s-go').click()")
time.sleep(1.2)
print("rows:", c.ev(F+"d.querySelectorAll('#s-body .sp-row').length"))
print("row focus:", c.ev(F+"(function(){var f=d.querySelector('#s-body .sp-row.focus');return f?f.dataset.i:'none'})()"))
c.shot("music-19-searchpage")
c.key("ArrowDown",True,0.3)
print("row focus2:", c.ev(F+"(function(){var f=d.querySelector('#s-body .sp-row.focus');return f?f.dataset.i:'none'})()"))
c.key("Enter",True,1.2)
print("player:", c.ev(F+"d.getElementById('player').classList.contains('on')"), "page:", c.ev(F+"d.getElementById('s-page').classList.contains('on')"))
c.key("Escape",True,0.6)   # 回货架
print("after back host:", c.ev("document.getElementById('appHost').classList.contains('on')"))
c.key("Enter",False,1.6)
c.key("ArrowUp",True,0.4)
for _ in range(4):
    if c.ev(F+"(function(){var f=d.querySelector('.focus');return !!(f&&f.dataset&&f.dataset.tab==='2')})()"): break
    c.key("ArrowRight",True,0.3)
c.key("Enter",True,0.7)
print("reopen:", c.ev(F+"d.getElementById('s-page').classList.contains('on')"))
c.key("Escape",True,0.6)
print("closed:", c.ev(F+"d.getElementById('s-page').classList.contains('on')"))
