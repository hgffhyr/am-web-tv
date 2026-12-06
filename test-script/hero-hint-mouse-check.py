import json
import os
import time

os.environ.setdefault("CDP_PORT", "9222")
os.environ.setdefault("APP_BASE", "http://127.0.0.1:8787")

from e2e_cdp import CDP
import e2e_cdp as cdp_mod

c = CDP()
c.cmd("Page.reload", {"ignoreCache": True})
time.sleep(3)


def snap():
    return json.loads(c.ev("""JSON.stringify({
      text: (document.getElementById('hSub') || {}).textContent || '',
      vis: getComputedStyle(document.getElementById('hSub')).visibility,
      heroVis: getComputedStyle(document.getElementById('hero')).visibility,
      hero: document.getElementById('hero').style.visibility,
      tiles: [...document.querySelectorAll('.tile')].map(function (t) {
        var r = t.getBoundingClientRect();
        return { name: t.dataset.name, x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })
    })"""))


s0 = snap()
print("initial:", json.dumps(s0, ensure_ascii=False))
c.shot("hero-hint-off")

t = s0["tiles"][0]
c.cmd("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": t["x"], "y": t["y"], "button": "none"})
time.sleep(1)
s1 = snap()
print("tile:", json.dumps(s1, ensure_ascii=False))
c.shot("hero-hint-on")

c.cmd("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": 10, "y": 540, "button": "none"})
time.sleep(1)
s2 = snap()
print("off:", json.dumps(s2, ensure_ascii=False))
c.shot("hero-hint-off2")
print("errors:", cdp_mod.ERRORS[-5:])

assert s0["vis"] == "hidden" and s0["text"] == "" and s0["heroVis"] == "hidden"
assert s1["vis"] == "visible" and s1["text"] == "点击打开" and s1["heroVis"] == "visible"
assert s2["vis"] == "hidden" and s2["text"] == "" and s2["heroVis"] == "hidden"
print("PASS")
