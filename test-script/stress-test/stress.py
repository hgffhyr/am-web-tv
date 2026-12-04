#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""压力测试：把「桌面 ↔ 音乐」的完整交互循环跑 N 遍，每遍校验同一组不变式。

关注三件事：
  1. 功能不退化（每一遍的断言都必须过，不是只看最后一遍）
  2. 无内存/节点泄漏（每遍采样 JS 堆与 DOM 节点数）
  3. 无页面异常（Runtime.exceptionThrown 全程收集）

用法：python3 test/stress.py --rounds 100
"""
import argparse, json, os, sys, time
# 公共 CDP 客户端在上一层
tsys = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, tsys)
from e2e_cdp import CDP, BASE, SHOTS

FRAME = "document.getElementById('appFrame')"


def frame_ev(c, expr):
    return c.ev("(function(){var d=%s.contentDocument;var w=%s.contentWindow;%s})()" % (FRAME, FRAME, expr))


class Round:
    def __init__(self, c, n):
        self.c, self.n = c, n
        self.bad = []

    def ok(self, name, cond, detail=""):
        if not cond:
            self.bad.append("%s (%s)" % (name, str(detail)[:100]))

    def run(self):
        c = self.c
        # 0. 每轮都整页重载：既保证起点一致，也顺带压冷启动（音乐 iframe 每次都是冷的）
        c.goto(BASE + "/?r=" + str(self.n), 4.5)   # 每轮换 URL：躲开 Chrome 对 index.html 的启发式缓存
        # 1. 桌面：焦点存在，上键拉控制中心，Esc 关闭
        self.ok("home 焦点", c.ev("!!document.querySelector('.tile.focused')"))
        self.ok("Top Shelf", c.ev("document.getElementById('hTitle').textContent.length>0"))
        c.key("ArrowRight", False, 0.3)
        c.key("ArrowLeft", False, 0.3)
        c.key("ArrowUp", False, 0.5)
        self.ok("控制中心打开", c.ev("document.getElementById('cc').classList.contains('open')"))
        c.key("Escape", False, 0.4)
        self.ok("控制中心关闭", not c.ev("document.getElementById('cc').classList.contains('open')"))

        # 2. 进音乐
        c.key("Enter", False, 1.6)
        self.ok("进入音乐", c.ev("document.getElementById('appHost').classList.contains('on')"))
        self.ok("stage 可见", frame_ev(c, "return getComputedStyle(d.getElementById('stage')).opacity==='1'"))
        self.ok("Top Shelf 让位", c.ev("document.getElementById('tv').classList.contains('heroOff')"))

        # 3. 返回语义：内容行 → tab；tab 上返回 = 直接回主屏（tvOS 没有退出确认框）
        c.key("Escape", True, 0.6)
        self.ok("返回落播放列表 tab", frame_ev(c, "var f=d.querySelector('.focus');return !!f&&f.id==='tab-plist'"))
        c.key("Escape", True, 0.9)
        self.ok("tab 上返回直接回主屏", not c.ev("document.getElementById('appHost').classList.contains('on')"))
        self.ok("没有退出确认框", frame_ev(c, "return !d.getElementById('quit').classList.contains('on')"))
        time.sleep(0.3)
        c.key("Enter", False, 1.7)      # 重进音乐，继续后面的用例
        self.ok("退出后能重进", c.ev("document.getElementById('appHost').classList.contains('on')"))

        # 4. 货架：下键进货架、右移、返回回 tab
        c.key("ArrowDown", True, 0.6)
        self.ok("下键进货架", frame_ev(c, "var f=d.querySelector('.focus');return !!f&&Number(f.dataset.row)>=1"))
        c.key("ArrowRight", True, 0.35)
        c.key("Escape", True, 0.6)
        self.ok("再返回回 tab", frame_ev(c, "var f=d.querySelector('.focus');return !!f&&f.id==='tab-plist'"))

        # 5. 资料库：从 tab 行往左两格（搜索在左一，资料库在左二）
        c.key("ArrowLeft", True, 0.3)
        c.key("ArrowLeft", True, 0.4)
        c.key("Enter", True, 1.0)
        self.ok("资料库打开", frame_ev(c, "return d.getElementById('library').classList.contains('on')"))
        c.key("Escape", True, 0.7)
        self.ok("资料库返回落在现在收听",
                frame_ev(c, "var f=d.querySelector('.focus');return !!f&&f.dataset.tab==='0'"))
        c.key("Enter", True, 0.8)
        self.ok("返回后 Enter 不再进资料库",
                frame_ev(c, "return !d.getElementById('library').classList.contains('on')"))

        # 6. 搜索独立页：从「现在收听」往右两格到搜索 tab，Enter 开页
        c.key("ArrowRight", True, 0.3)
        c.key("ArrowRight", True, 0.35)
        c.key("Enter", True, 0.9)
        self.ok("搜索独立页打开", frame_ev(c, "return d.getElementById('s-page').classList.contains('on')"))
        frame_ev(c, "d.getElementById('s-q').value='测试';d.getElementById('s-go').click();return 1")
        self.ok("搜索结果已渲染", wait_for(c, "return d.querySelectorAll('#s-body .sp-row').length>0"))
        c.key("ArrowUp", True, 0.5)
        self.ok("结果区上键回搜索框",
                frame_ev(c, "return d.getElementById('sp-bar').classList.contains('focus')"))
        c.key("Escape", True, 0.7)
        self.ok("返回收起搜索页", frame_ev(c, "return !d.getElementById('s-page').classList.contains('on')"))

        # 7. 退出音乐再重进（黑屏/按键失效的老 bug）
        c.key("Escape", True, 0.6)      # 回到「播放列表」tab
        c.key("Escape", True, 0.6)      # 直接回主屏（tvOS 无确认框）
        self.ok("退出回桌面", wait_for(c, "return !document.getElementById('appHost').classList.contains('on')", 2.0, 0.15))
        time.sleep(0.7)                 # 等退场锁释放（440ms）与图标收回
        c.key("Enter", False, 1.2)
        self.ok("重进音乐可见", c.ev("document.getElementById('appHost').classList.contains('on')"))
        self.ok("重进 stage 不透明",
                frame_ev(c, "return getComputedStyle(d.getElementById('stage')).opacity==='1'"))
        return self.bad


def wait_for(c, expr, timeout=4.0, step=0.2):
    end = time.time() + timeout
    while time.time() < end:
        if frame_ev(c, expr):
            return True
        time.sleep(step)
    return False


def heap(c):
    """整个 renderer 的堆（iframe 也在同一个进程里），比分别读更准"""
    g = c.cmd("Runtime.getHeapUsage").get("result", {})
    used = g.get("usedSize") or 0
    return int(used), int(used)


def nodes(c):
    n1 = c.ev("document.getElementsByTagName('*').length")
    n2 = frame_ev(c, "return d.getElementsByTagName('*').length")
    try:
        return int(n1), int(n2)
    except Exception:
        return 0, 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--rounds", type=int, default=100)
    args = ap.parse_args()
    c = CDP()
    c.goto(BASE + "/", 6)
    fails = []
    heaps, doms = [], []
    t0 = time.time()
    for i in range(1, args.rounds + 1):
        r = Round(c, i)
        try:
            bad = r.run()
        except Exception as e:
            bad = ["异常中断：" + repr(e)[:120]]
        if bad:
            fails.append({"round": i, "bad": bad})
            print("round %03d  FAIL  %s" % (i, "; ".join(bad)), flush=True)
        else:
            print("round %03d  ok" % i, flush=True)
        h, dh = heap(c)
        n1, n2 = nodes(c)
        heaps.append((h, dh))
        doms.append((n1, n2))
        if i in (1, args.rounds // 2, args.rounds):
            c.shot("stress-%03d" % i)
    dur = time.time() - t0
    print("\n== 压力测试 %d 遍 ==" % args.rounds)
    print("失败轮次：%s" % (len(fails) if fails else 0))
    for f in fails[:10]:
        print("  round %03d: %s" % (f["round"], "; ".join(f["bad"])))
    def stat(name, vals):
        if not vals:
            return
        print("%s: 首 %s / 末 %s / 峰值 %s" % (name, vals[0], vals[-1], max(vals)))
    stat("主页面堆(KB)", [int(a / 1024) for a, _ in heaps])
    stat("iframe堆(KB)", [int(b / 1024) for _, b in heaps])
    stat("主页面节点数", [a for a, _ in doms])
    stat("iframe节点数", [b for _, b in doms])
    print("异常：%s" % ("无" if not ERRORS else len(ERRORS)))
    print("耗时 %.1fs（%.2fs/轮）" % (dur, dur / max(1, args.rounds)))
    return 1 if fails or ERRORS else 0


if __name__ == "__main__":
    from e2e_cdp import ERRORS
    sys.exit(main())
