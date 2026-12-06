#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""模拟「进音乐时网易云 API 还没就绪」：
  - 起一个 8800 页面服务，NM_BASE 指向尚未启动的 3992；
  - 打开音乐页，前几次 /json/home 必然失败；
  - 2s 后拉起 mock API；
  - 页面必须靠自身重试 + 服务端预热最终出 5 个货架，不能停在空白。
前置：9333 上的独立无头 Edge。
用法：python test-script/music-home-late-api-check.py
"""
import http.server
import json
import os
import socket
import subprocess
import sys
import threading
import time
import urllib.request
from urllib.parse import urlparse

os.environ.setdefault("CDP_PORT", "9333")
from e2e_cdp import CDP, ERRORS  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP_PORT = 8800
MOCK_PORT = 3992
BASE = "http://127.0.0.1:%d" % APP_PORT


class Mock(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        p = urlparse(self.path).path
        data = {
            "/user/account": {"code": 200, "profile": {"userId": 1, "nickname": "T"}},
            "/personalized": {"code": 200, "result": [{"id": 11, "name": "P", "picUrl": "", "playCount": 12345}]},
            "/personalized/newsong": {"code": 200, "result": [{"id": 12, "name": "S", "ar": [{"name": "A"}], "al": {"name": "AL", "picUrl": ""}, "dt": 1000}]},
            "/toplist/detail": {"code": 200, "list": [{"id": 13, "name": "T", "coverImgUrl": ""}]},
            "/recommend/songs": {"code": 200, "data": {"dailySongs": [{"id": 14, "name": "D", "ar": [{"name": "A"}], "al": {"name": "AL", "picUrl": ""}, "dt": 1000}]}},
            "/user/playlist": {"code": 200, "playlist": [{"id": 15, "name": "M", "trackCount": 2, "coverImgUrl": ""}]},
            "/top/playlist": {"code": 200, "playlists": [{"id": 16, "name": "HOT", "coverImgUrl": ""}]},
        }.get(p, {"code": 404})
        body = json.dumps(data).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def port_open(port):
    s = socket.socket()
    s.settimeout(0.3)
    try:
        return s.connect_ex(("127.0.0.1", port)) == 0
    finally:
        s.close()


def heartbeat():
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    while True:
        try:
            opener.open(BASE + "/json/ping", timeout=1).read()
        except Exception:
            pass
        time.sleep(0.8)


def main():
    env = dict(os.environ, AM_PORT=str(APP_PORT), AM_SRC="nm", NM_BASE="http://127.0.0.1:%d" % MOCK_PORT)
    log = open(os.path.join(ROOT, "build", "music-home-late-8800.log"), "w", encoding="utf-8")
    app = subprocess.Popen([os.path.join(ROOT, "node.exe"), "server.js"], cwd=ROOT, env=env,
                           stdout=log, stderr=subprocess.STDOUT)
    srv = None
    try:
        for _ in range(80):
            if port_open(APP_PORT):
                break
            time.sleep(0.1)
        else:
            raise RuntimeError("server 8800 未启动")

        threading.Thread(target=heartbeat, daemon=True).start()
        c = CDP()
        c.cmd("Page.bringToFront")
        c.goto(BASE + "/music?embed=1", 0.8)

        # 此刻 mock 仍未启动，页面前几次请求应失败
        down = c.ev("({n:document.querySelectorAll('.shelf').length,loading:(document.getElementById('loading')||{}).textContent})")
        print("API 未就绪时:", down)

        time.sleep(1.4)
        srv = http.server.ThreadingHTTPServer(("127.0.0.1", MOCK_PORT), Mock)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        print("mock API 已启动")

        state = c.ev("""
          (async function(){
            var t0 = performance.now();
            for (var i = 0; i < 160; i++) {
              var n = document.querySelectorAll('.shelf').length;
              var ld = document.getElementById('loading');
              var hidden = !ld || getComputedStyle(ld).display === 'none';
              if (n === 5 && hidden) return { ms: Math.round(performance.now()-t0), shelves:n,
                                               cards:document.querySelectorAll('.card').length,
                                               ids:[].map.call(document.querySelectorAll('.shelf'),function(s){return s.id||s.dataset.id||'';}) };
              await new Promise(function(r){ setTimeout(r, 100); });
            }
            var ld2 = document.getElementById('loading');
            return { ms:-1, shelves:document.querySelectorAll('.shelf').length,
                     ids:[].map.call(document.querySelectorAll('.shelf'),function(s){return s.id||s.dataset.id||'';}),
                     loading:ld2 ? ld2.textContent : 'missing' };
          })()
        """)
        print("恢复结果:", state)
        print("截图:", c.shot("music-home-late-api"))
        assert state and state["shelves"] == 5 and state["cards"] > 0, state
        assert not ERRORS, ERRORS[:3]
        print("ALL PASS")
    finally:
        if srv:
            srv.shutdown()
        app.terminate()
        try:
            app.wait(timeout=3)
        except Exception:
            app.kill()


if __name__ == "__main__":
    main()
