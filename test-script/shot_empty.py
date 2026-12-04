import time
from e2e_cdp import CDP, BASE
c=CDP(); c.goto(BASE+"/?e=1",5)
c.key("Enter",False,1.7)
# 搜索 tab → 输入无结果关键词
c.ev("(function(){var d=document.getElementById('appFrame').contentDocument;d.getElementById('q').value='zzzzzz';d.getElementById('qgo').click();return 1})()")
time.sleep(1.2)
print("empty search:", c.ev("(function(){var d=document.getElementById('appFrame').contentDocument;var e=d.querySelector('.empty');return e?e.innerText.replace(/\\n/g,' / '):'none'})()"))
c.shot("music-18-empty-search")
# 资料库空的最近喜欢（替身数据可能非空，强制清空重绘）
c.ev("(function(){var d=document.getElementById('appFrame').contentDocument;return 1})()")
