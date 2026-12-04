import time
from e2e_cdp import CDP, BASE
c=CDP(); c.goto(BASE+"/?p=1",5)
def st(pid):
    return c.ev("(function(){var d=document.getElementById('appFrame').contentDocument;var p=d.getElementById('%s');if(!p)return 'nopanel';var s=getComputedStyle(p);return s.transform+' | '+s.opacity})()"%pid)
c.key("Enter",False,1.7)
print("host:", c.ev("document.getElementById('appHost').className"))
print("doc:", c.ev("(function(){var d=document.getElementById('appFrame').contentDocument;return d?d.querySelectorAll('.card').length:-1})()"))
print("focus:", c.ev("(function(){var d=document.getElementById('appFrame').contentDocument;var f=d.querySelector('.focus');return f?f.className:'none'})()"))
c.key("ArrowDown",True,0.6)
print("focus2:", c.ev("(function(){var d=document.getElementById('appFrame').contentDocument;var f=d.querySelector('.focus');return f?f.className:'none'})()"))
c.key("Enter",True,0.10)
o=[]
for _ in range(6): o.append(st("detail")); time.sleep(0.06)
print("open :", o)
c.shot("music-17-push-in")
time.sleep(0.7)
c.key("Escape",True,0.10)
cl=[]
for _ in range(6): cl.append(st("detail")); time.sleep(0.06)
print("close:", cl)
