import time
from e2e_cdp import CDP, BASE
c=CDP(); c.goto(BASE+"/?pu=1",5)
c.key("Enter",False,0.02)
samples=[]
for _ in range(9):
    samples.append(c.ev("(function(){var t=document.querySelector('.tile.pushing');var h=document.getElementById('appHost');var s=getComputedStyle(t||document.body);return (t?'T '+s.transform+' '+s.opacity:'T end')+' | H '+getComputedStyle(h).opacity})()"))
    time.sleep(0.06)
for x in samples: print(x)
print("host on:", c.ev("document.getElementById('appHost').classList.contains('on')"))
time.sleep(1.5)
c.key("Escape",True,0.02)
for _ in range(8):
    print("back:", c.ev("(function(){var t=document.querySelector('.tile.returning');var h=document.getElementById('appHost');return (t?'R '+getComputedStyle(t).transform.split(',')[0].replace('matrix(',''):'R end')+' | H '+getComputedStyle(h).opacity})()"))
    time.sleep(0.06)
