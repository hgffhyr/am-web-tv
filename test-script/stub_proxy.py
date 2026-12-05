import http.server,json,urllib.request,urllib.parse,os
ROOT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','public')
HOME={"shelves":[
 {"title":"推荐歌单","note":"","items":[{"id":"p%d"%k,"attributes":{"name":"歌单%d"%k,"curatorName":"x","artwork":{"url":"https://p1.music.126.net/x.jpg"}}} for k in range(4)]},
 {"title":"新歌速递","note":"","items":[{"id":"t%d"%k,"attributes":{"name":"新歌%d"%k,"artistName":"y","artwork":{"url":"https://p1.music.126.net/x.jpg"}}} for k in range(6)]}]}
LIB={"loggedIn":True,"likedIds":["t0","t1","t2"],
 "albums":[{"id":"al1","name":"专辑A","sub":"歌手A","art":"https://p1.music.126.net/x.jpg","trackCount":3},
           {"id":"al2","name":"专辑B","sub":"歌手B","art":"https://p1.music.126.net/x.jpg","trackCount":3}],
 "artists":[],"playlists":[],
 "liked":[{"id":"t%d"%k,"type":"songs","attributes":{"name":"最近%d"%k,"artistName":"测试","artwork":{"url":"https://p1.music.126.net/x.jpg"}}} for k in range(8)]}
ALBUM={"album":{"attributes":{"name":"专辑A","artistName":"歌手A","trackCount":3}},"tracks":[{"id":"t%d"%k,"attributes":{"name":"曲目%d"%k,"artistName":"歌手A","durationInMillis":200000}} for k in range(3)]}
SEARCH={"items":[{"id":"s%d"%k,"type":"songs","attributes":{"name":"歌%d"%k,"artistName":"测试"}} for k in range(6)]}
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self,*a,**k): super().__init__(*a,directory=ROOT,**k)
    def log_message(self,*a): pass
    def _j(self,o):
        b=json.dumps(o).encode(); self.send_response(200); self.send_header('Content-Type','application/json'); self.send_header('Content-Length',str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        p=self.path.split('?')[0]
        if p=='/json/nm/state':
            # /tmp/force_gate 存在时返回未登录，用来测登录门禁
            if os.path.exists('/tmp/force_gate'):
                return self._j({"loggedIn":False,"nickname":""})
            return self._j({"loggedIn":True,"user":{"nickname":"test"}})
        if p=='/json/weather':
            return self._j({"ok":True,"city":"武汉","lat":30.59,"lon":114.3,"temp":17,
                            "code":0,"text":"晴","icon":"sun","at":0})
        if p=='/json/home': return self._j(HOME)
        if p=='/json/nm/library': return self._j(LIB)
        if p=='/json/nm/liked': return self._j({"ids":["t0","t1","t2"]})
        if p=='/json/album': return self._j(ALBUM)
        if p=='/json/preview': return self._j({"previewUrl":"","stream":""})
        if p=='/json/search':
            # 以 zz 开头的查询返回空结果，用来测空状态
            q=urllib.parse.parse_qs(self.path.split('?',1)[1] if '?' in self.path else '').get('q',[''])[0]
            return self._j({"items":[]} if q.startswith('zz') else SEARCH)
        if p=='/music': self.path='/index.html'
        elif p=='/': self.path='/home.html'
        elif p=='/json/apps': pass
        if p.startswith('/json/'):
            try:
                with urllib.request.urlopen('http://127.0.0.1:8787'+self.path,timeout=5) as r:
                    b=r.read(); self.send_response(r.status); self.send_header('Content-Type',r.headers.get('Content-Type','application/json')); self.send_header('Content-Length',str(len(b))); self.end_headers(); self.wfile.write(b)
            except Exception as e:
                self.send_error(502)
            return
        return super().do_GET()
http.server.ThreadingHTTPServer(('127.0.0.1',int(os.environ.get('PORT','8790'))),H).serve_forever()
