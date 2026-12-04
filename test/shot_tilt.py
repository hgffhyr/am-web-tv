import time
from e2e_cdp import CDP, BASE, ERRORS
c=CDP(); c.goto(BASE+"/?tilt=1",5)
c.key("Enter", False, 1.6)
print("host on:", c.ev("document.getElementById('appHost').classList.contains('on')"))
c.key("ArrowDown", True, 0.5)   # 进货架
c.key("ArrowRight", True, 0.12) # 右移，抓倾斜瞬间
print("tx/ty:", c.ev("var d=document.getElementById('appFrame').contentDocument;var f=d.querySelector('.card.focus');f?f.style.getPropertyValue('--tx')+'/'+f.style.getPropertyValue('--ty'):'none'"))
c.shot("music-15-tilt")
time.sleep(0.5)
print("settled:", c.ev("var d=document.getElementById('appFrame').contentDocument;var f=d.querySelector('.card.focus');f?f.style.getPropertyValue('--tx')+'/'+f.style.getPropertyValue('--ty'):'none'"))
c.key("ArrowDown", True, 0.5)   # 进歌曲行
c.key("ArrowRight", True, 0.12)
print("row tx:", c.ev("var d=document.getElementById('appFrame').contentDocument;var f=d.querySelector('.trow.focus');f?f.style.getPropertyValue('--tx'):'none'"))
c.shot("music-16-tilt-row")
print("errs:", len(ERRORS))
