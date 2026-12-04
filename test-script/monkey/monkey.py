#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Monkey 测试 v2：随机乱按方向键 / Enter / 返回，看会不会卡死、白屏、焦点丢失。

判定「卡住」：
  1. 结构冻结：连续 N 次按键页面状态签名完全不变（签名含：页面路径、焦点元素、
     各面板开合、Top Shelf 标题、音乐页层/节点、退出确认/资料库/列表页、
     两边的 DOM 节点总数）→ 冻死。
  2. 死屏：进了音乐但 #stage 长时间透明。
  3. 无焦点：当前页面连续多次一个焦点元素都没有（键盘彻底没落点）。
  4. 空白页：body 文本几乎为空且没图片（白屏）。

进到别的 App（/netflix、/phone-auth）不算 bug；Monkey 在里面按十几下会自己退回主页继续。

用法：
  python3 test/monkey.py --keys 600 --seed 1 --wait 0.1
前置同 e2e_cdp.py：server 8787 + stub_proxy 8790 + chromium 9337
"""
import argparse, json, os, random, sys, threading, time
tsys = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, tsys)
from e2e_cdp import CDP, BASE
import e2e_cdp

KEYS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "Escape"]

SIG_JS = r"""(function(){
  function act(doc){
    var e=doc.querySelector('.focus')||doc.querySelector('.focused')||doc.querySelector('.on');
    if(!e) return '-';
    var ds=e.dataset||{};
    return (e.id||'')+'|'+(ds.tab||'')+'/'+(ds.row||'')+'/'+(ds.col||'')+'|'+(e.className||'');
  }
  var o={url:location.pathname+location.search};
  o.desk=act(document);
  o.bodyLen=(document.body?document.body.innerText:'').trim().length;
  o.imgs=document.images.length;
  ['cc','pers','menu','icons'].forEach(function(id){
    var el=document.getElementById(id); if(el) o[id]=el.classList.contains('open');
  });
  var h=document.getElementById('hTitle'); o.hero=h?h.textContent:'';
  try{
    var f=document.getElementById('appFrame');
    var ah=document.getElementById('appHost');
    o.host=!!f&&!!ah&&ah.classList.contains('on');
    if(f&&f.contentDocument){
      var d=f.contentDocument;
      o.murl=(d.location&&d.location.pathname)||'';
      o.mf=act(d);
      var st=d.getElementById('stage');
      if(st){ o.stageOp=getComputedStyle(st).opacity; o.stageCls=st.className; }
      ['quit','library','pl'].forEach(function(id){
        var el=d.getElementById(id); if(el) o[id]=el.classList.contains('on');
      });
      o.mnodes=d.getElementsByTagName('*').length;
    }
  }catch(e){ o.ferr=String(e).slice(0,80); }
  o.nodes=document.getElementsByTagName('*').length;
  return JSON.stringify(o);
})()"""

SIG_KEYS = ("url", "host", "cc", "pers", "menu", "icons", "hero", "desk", "mf",
            "quit", "lib", "pl", "stageCls", "nodes", "mnodes", "murl")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--keys", type=int, default=600)
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--freeze", type=int, default=40, help="连续多少次状态不变算卡死")
    ap.add_argument("--wait", type=float, default=0.1)
    a = ap.parse_args()

    random.seed(a.seed)
    if os.environ.get("MONKEY_DEBUG"):
        import faulthandler
        faulthandler.dump_traceback_later(45, repeat=True)
    c = CDP()
    recoveries = [0]

    def recover():
        nonlocal c
        try:
            c.ws.close()
        except Exception:
            pass
        time.sleep(1.5)
        try:
            c = CDP()
            c.goto(BASE + "/?m=%d" % (a.seed + recoveries[0]), 4)
        except Exception:
            pass
        recoveries[0] += 1

    try:
        c.goto(BASE + "/?m=%d" % a.seed, 5)
    except Exception:
        recover()

    def num(x):
        try:
            return int(float(x))
        except Exception:
            return 0

    def safe(fn, *args, **kw):
        """直接调用；单次收发超时由 socket timeout 负责，异常走外层 recover()。"""
        return fn(*args, **kw)

    def snap():
        raw = safe(c.ev, SIG_JS)
        try:
            return json.loads(raw)
        except Exception:
            return {"_raw": str(raw)[:160]}

    bad, trail = [], []
    heap0 = heap1 = 0
    last_sig, same = None, 0
    dead = nofocus = blank = 0
    other_streak = 0
    t0 = time.time()

    for i in range(1, a.keys + 1):
      try:
        s = snap()
        if "_raw" in s:
            bad.append("第 %d 次：读不到页面状态（%s）" % (i, s["_raw"]))
            break

        path = str(s.get("url", ""))
        in_app = bool(s.get("host"))
        # 其它 App（/netflix、/phone-auth）目前没有键盘层，按几下就回主页，不算卡住
        if path not in ("/", "/index.html"):
            other_streak += 1
            safe(c.key, "Enter", False, a.wait)
            trail.append("%03d OTHER(%s)" % (i, path))
            if other_streak >= 6:
                other_streak = 0
                safe(c.goto, BASE + "/?m=%d" % a.seed, 3.5)
                last_sig, same = None, 0
                nfocus_same, nfocus_url = 0, ""
                trail.append("%03d BACK-HOME" % i)
            continue
        else:
            other_streak = 0

        k = random.choice(KEYS)
        hold = (k == "Enter" and random.random() < 0.05)
        target = in_app if random.random() > 0.125 else (not in_app)

        if hold:
            doc = ("document.getElementById('appFrame').contentDocument" if (target and in_app) else "document")
            safe(c.ev, "(function(){var d=%s;d.dispatchEvent(new KeyboardEvent('keydown',"
                 "{key:'Enter',bubbles:true,cancelable:true}));return 1})()" % doc)
            time.sleep(0.6)
            safe(c.ev, "(function(){var d=%s;d.dispatchEvent(new KeyboardEvent('keyup',"
                 "{key:'Enter',bubbles:true,cancelable:true}));return 1})()" % doc)
            time.sleep(a.wait)
            trail.append("%03d LONG(%s)" % (i, "app" if target else "desk"))
        else:
            safe(c.key, k, target, a.wait)
            trail.append("%03d %s(%s)" % (i, k, "app" if target else "desk"))

        s2 = snap()
        if "_raw" in s2:
            bad.append("第 %d 次按键后状态读不出：%s" % (i, s2["_raw"]))
            safe(c.shot, "monkey-die-seed%d" % a.seed)
            break

        sig = json.dumps({k2: s2.get(k2) for k2 in SIG_KEYS}, sort_keys=True)
        if sig == last_sig:
            same += 1
        else:
            same, last_sig = 0, sig
        if same >= a.freeze:
            bad.append("第 %d 次：连续 %d 次按键状态一字未变（疑似卡死）%s" % (i, same, sig[:220]))
            safe(c.shot, "monkey-freeze-seed%d" % a.seed)
            break

        op = s2.get("stageOp")
        dead = dead + 1 if (s2.get("host") and op == "0") else 0
        if dead >= 25:
            bad.append("第 %d 次：进了音乐但 #stage 连续透明，疑似黑屏" % i)
            safe(c.shot, "monkey-black-seed%d" % a.seed)
            break

        scope = s2.get("mf") if s2.get("host") else s2.get("desk")
        # 无焦点要「同一页面连续」才认，避免切页瞬间的脏样本
        if scope == "-":
            if str(s2.get("url")) == str(s.get("url")):
                nofocus += 1
        else:
            nofocus = 0
        if nofocus >= 25:
            bad.append("第 %d 次：当前页面连续 %d 次没有任何焦点元素" % (i, nofocus))
            safe(c.shot, "monkey-nofocus-seed%d" % a.seed)
            break

        blank = blank + 1 if (num(s2.get("bodyLen")) < 40 and num(s2.get("imgs")) == 0) else 0
        if blank >= 20:
            bad.append("第 %d 次：页面几乎空白（bodyLen=%s imgs=%s url=%s）"
                       % (i, s2.get("bodyLen"), s2.get("imgs"), s2.get("url")))
            safe(c.shot, "monkey-blank-seed%d" % a.seed)
            break

        if i == 1:
            heap0 = num(safe(c.ev, "(performance.memory&&performance.memory.usedJSHeapSize)||0"))
        if i % 100 == 0:
            heap1 = num(safe(c.ev, "(performance.memory&&performance.memory.usedJSHeapSize)||0"))
            print("  %05d  heap=%dKB  url=%s  nodes=%s/%s  reconn=%d"
                  % (i, heap1 // 1024, s2.get("url"), s2.get("nodes"), s2.get("mnodes"),
                     recoveries[0]), flush=True)
      except Exception as ex:
        bad.append("第 %d 次：CDP 通信超时/断开（%s），已重连" % (i, str(ex)[:80]))
        c.shot("monkey-timeout-seed%d" % a.seed) if False else None
        recover()
        continue

    # 收尾：回桌面，确认键盘还能用
    for _ in range(10):
        st = snap()
        if str(st.get("url")) in ("/", "/index.html") and not st.get("host"):
            break
        safe(c.key, "Escape", False, a.wait)
    st = snap()
    seen = []
    for k in ("ArrowLeft", "ArrowRight", "ArrowLeft"):
        safe(c.key, k, False, max(a.wait, 0.25))
        seen.append(snap().get("desk"))
    if str(st.get("url")) in ("/", "/index.html") and len(set(seen)) == 1:
        bad.append("收尾：回桌面后左右键各按几次，焦点始终停在 %s" % str(seen[0])[:100])
        c.shot("monkey-endstuck-seed%d" % a.seed)
    c.shot("monkey-end-seed%d" % a.seed)

    dt = time.time() - t0
    heap1 = num(safe(c.ev, "(performance.memory&&performance.memory.usedJSHeapSize)||0"))
    print("\n== Monkey 结果（seed=%d, %d 次按键, %.0f 次/秒）==" % (a.seed, a.keys, a.keys / dt))
    print("问题：%s" % ("无" if not bad else ""))
    for b in bad:
        print("  - " + b)
        print("    last: " + " ".join(trail[-25:]))
    print("堆：首 %dKB → 末 %dKB" % (heap0 // 1024, heap1 // 1024))
    print("节点：%s / iframe %s" % (st.get("nodes"), st.get("mnodes")))
    print("页面异常：%d" % len(e2e_cdp.ERRORS))
    for e in e2e_cdp.ERRORS[:5]:
        print("  ! " + e[:180])
    return 0 if not bad else 1


if __name__ == "__main__":
    sys.exit(main())
