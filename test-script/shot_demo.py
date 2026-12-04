import time, os
os.environ["APP_BASE"]="http://127.0.0.1:8899"
from e2e_cdp import CDP
c=CDP(); c.goto("http://127.0.0.1:8899/",4)
print("tiles:", c.ev("document.querySelectorAll('#plateRow .tile').length"))
print("hero:", c.ev("document.getElementById('hTitle').textContent"))
c.shot("demo-home")
c.key("Enter",False,2.0)
print("host:", c.ev("document.getElementById('appHost').classList.contains('on')"))
print("cards:", c.ev("(function(){var d=document.getElementById('appFrame').contentDocument;return d?d.querySelectorAll('.card,.trow').length:-1})()"))
c.shot("demo-music")
