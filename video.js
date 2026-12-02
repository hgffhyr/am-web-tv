/* ================= 影视模块（Netflix 风格） =================
   职责：
     1) 影片目录：data/video-catalog.json，第一次跑自动写入示例目录
     2) 片源：data/media/ 里的本地文件 + data/video-sources.json 里手填的自有地址
     3) 带 Range 的流式输出，mp4 才能拖动进度条
   不接任何第三方解析/盗链接口，片源只能是自己的文件或自己的地址。
*/
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const DATA = path.join(ROOT, "data");
const MEDIA = path.join(DATA, "media");
const CATALOG_FILE = path.join(DATA, "video-catalog.json");
const SOURCES_FILE = path.join(DATA, "video-sources.json");

const VIDEO_EXT = [".mp4", ".m4v", ".webm", ".mov", ".ts", ".m3u8"];

/* ---------- 示例目录（第一次运行写入，之后随便改） ---------- */
const DEMO = [
  {
    id: "p01", title: "星际救援", year: 2025, type: "电影", runtime: 132,
    genres: ["科幻", "灾难"], maturity: "13+", rating: 8.6,
    poster: "/video-img/p01.jpg", backdrop: "/video-img/b01.jpg",
    synopsis: "土星环外的一座废弃空间站突然恢复信号。救援队抵达时，发现所有舱门都从内部反锁，而记录仪里最后一段画面，是他们自己。"
  },
  {
    id: "p02", title: "长夜将至", year: 2024, type: "剧集", seasons: 2,
    genres: ["犯罪", "悬疑"], maturity: "16+", rating: 8.9,
    poster: "/video-img/p02.jpg", backdrop: "/video-img/b02.jpg",
    synopsis: "连续七天暴雨，七个人在同一条巷子里失踪。退休刑警回到他三十年前没能结案的地方，发现雨停的那天，才是真正的开始。"
  },
  {
    id: "p03", title: "长安十二时", year: 2025, type: "剧集", seasons: 1,
    genres: ["古装", "历史"], maturity: "13+", rating: 8.4,
    poster: "/video-img/p03.jpg", backdrop: "/video-img/b03.jpg",
    synopsis: "天宝年间，长安城十二个时辰内连发三起命案，每具尸体手里都握着一枚不属于本朝的铜钱。不良人奉命查案，却发现线索指向宫城之内。"
  },
  {
    id: "p04", title: "无声证词", year: 2023, type: "电影", runtime: 118,
    genres: ["悬疑", "剧情"], maturity: "16+", rating: 7.9,
    poster: "/video-img/p04.jpg",
    synopsis: "一场没有目击者的凶案，一份被篡改的笔录。年轻律师接手时只剩十一天，而唯一能作证的人，已经三年没有开口说话。"
  },
  {
    id: "p05", title: "山海食堂", year: 2024, type: "剧集", seasons: 3,
    genres: ["治愈", "都市"], maturity: "全年龄", rating: 8.2,
    poster: "/video-img/p05.jpg",
    synopsis: "巷子深处的小馆子只做四道菜，来的人却各有各的难。老板不问名字，只问一句：今天想吃什么。"
  },
  {
    id: "p06", title: "逆风", year: 2025, type: "电影", runtime: 106,
    genres: ["运动", "励志"], maturity: "全年龄", rating: 7.6,
    poster: "/video-img/p06.jpg",
    synopsis: "小城体校的短跑队只剩三个人。教练是个被禁赛八年的前全国冠军，他要的不是奖牌，是让这几个孩子跑完自己没跑完的那一百米。"
  },
  {
    id: "p07", title: "潮汐", year: 2023, type: "电影", runtime: 97,
    genres: ["爱情", "文艺"], maturity: "13+", rating: 7.4,
    poster: "/video-img/p07.jpg",
    synopsis: "他们在海边的小镇认识，每年只见一次，见面的日子是潮水最高那天。第十年，潮水没有来。"
  },
  {
    id: "p08", title: "铁锈纪元", year: 2026, type: "电影", runtime: 141,
    genres: ["科幻", "废土"], maturity: "16+", rating: 8.1,
    poster: "/video-img/p08.jpg",
    synopsis: "大断电后的第四十年，人类住在半埋进沙里的钢铁巨构中。少年在最低层发现一台还能转动的机器，它说它记得人类原来的样子。"
  },
  {
    id: "p09", title: "云端之上", year: 2024, type: "动画", runtime: 102,
    genres: ["动画", "冒险"], maturity: "全年龄", rating: 8.8,
    poster: "/video-img/p09.jpg",
    synopsis: "世界被云海分成上下两层，住在下层的人从没见过太阳。少女修好了一艘报废的系留飞艇，想去看看云上面到底有什么。"
  },
  {
    id: "p10", title: "深潜", year: 2025, type: "纪录片", episodes: 6,
    genres: ["纪录片", "自然"], maturity: "全年龄", rating: 9.1,
    poster: "/video-img/p10.jpg",
    synopsis: "跟随科考船在南太平洋下潜一千八百米，记录人类第一次完整拍到座头鲸迁徙路线的全过程。"
  },
  {
    id: "p11", title: "第七封信", year: 2023, type: "电影", runtime: 111,
    genres: ["惊悚", "悬疑"], maturity: "18+", rating: 7.8,
    poster: "/video-img/p11.jpg",
    synopsis: "祖宅阁楼里找到六封没寄出的信，每封都预告了一件真事。第七封的日期是明天。"
  },
  {
    id: "p12", title: "硅基", year: 2026, type: "剧集", seasons: 1,
    genres: ["科幻", "赛博朋克"], maturity: "16+", rating: 8.5,
    poster: "/video-img/p12.jpg",
    synopsis: "义体普及的第三十年，一名检测员在例行维护中发现自己的记忆被人改过四次。而每一次修改，都发生在同一家医院。"
  }
];

function ensureDirs() {
  for (const d of [DATA, MEDIA]) {
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  }
  if (!fs.existsSync(CATALOG_FILE)) {
    fs.writeFileSync(CATALOG_FILE, JSON.stringify({ items: DEMO }, null, 2), "utf8");
  }
  if (!fs.existsSync(SOURCES_FILE)) {
    fs.writeFileSync(SOURCES_FILE, JSON.stringify({
      _说明: "在这里给影片指定自己的片源地址，key 是影片 id，值可以是 http(s) 的 mp4 或 m3u8，或 /media/文件名",
      example: ""
    }, null, 2), "utf8");
  }
}

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { return fallback; }
}

function catalog() {
  const c = readJSON(CATALOG_FILE, { items: [] });
  const items = Array.isArray(c) ? c : (c.items || []);
  return items.filter(x => x && x.id && x.title);
}

/** data/media 里的本地视频 */
function localMedia() {
  try {
    return fs.readdirSync(MEDIA)
      .filter(f => VIDEO_EXT.includes(path.extname(f).toLowerCase()))
      .map(f => {
        const st = fs.statSync(path.join(MEDIA, f));
        return { file: f, url: "/media/" + encodeURIComponent(f), size: st.size, mtime: st.mtimeMs };
      });
  } catch (e) { return []; }
}

const norm = s => String(s || "").toLowerCase().replace(/[\s\-_.·—()（）\[\]【】]/g, "");

/** 给一部片找片源：手填地址 > 文件名包含片名 > 无 */
function resolveSource(item, sources, media) {
  const hand = sources && typeof sources === "object" ? sources[item.id] : "";
  if (hand && /^(https?:)?\/\//.test(hand) || /^\/media\//.test(hand || "")) {
    return { url: hand, kind: "hand" };
  }
  const t = norm(item.title);
  const hit = media.find(m => norm(m.file).includes(t)) ||
              media.find(m => t.includes(norm(path.basename(m.file, path.extname(m.file)))));
  if (hit) return { url: hit.url, kind: "local", file: hit.file };
  return null;
}

function withSource(items) {
  const sources = readJSON(SOURCES_FILE, {});
  const media = localMedia();
  return items.map(it => {
    const s = resolveSource(it, sources, media);
    return Object.assign({}, it, {
      backdrop: it.backdrop || it.poster,
      source: s ? s.url : "",
      sourceKind: s ? s.kind : ""
    });
  });
}

/** 首页数据：一个 hero + 若干行 */
function homePayload() {
  const items = withSource(catalog());
  const by = f => items.filter(f);
  const rows = [
    { key: "hot", title: "热门推荐", items: [...items].sort((a, b) => (b.rating || 0) - (a.rating || 0)) },
    { key: "tv", title: "剧集", items: by(i => i.type === "剧集") },
    { key: "movie", title: "电影", items: by(i => i.type === "电影") },
    { key: "doc", title: "纪录片", items: by(i => i.type === "纪录片" || (i.genres || []).includes("纪录片")) },
    { key: "anim", title: "动画", items: by(i => i.type === "动画") },
    { key: "new", title: "新上线", items: [...items].sort((a, b) => (b.year || 0) - (a.year || 0)) }
  ].filter(r => r.items.length);
  const hero = [...items].sort((a, b) => (b.rating || 0) - (a.rating || 0)).slice(0, 3);
  return { ok: true, hero, rows, total: items.length, media: localMedia().length };
}

function mimeOf(file) {
  return {
    ".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm",
    ".mov": "video/quicktime", ".ts": "video/mp2t", ".m3u8": "application/vnd.apple.mpegurl"
  }[path.extname(file).toLowerCase()] || "application/octet-stream";
}

function serveMedia(req, res, name) {
  const safe = path.basename(decodeURIComponent(name));
  const file = path.join(MEDIA, safe);
  if (!file.startsWith(MEDIA)) { res.writeHead(403).end(); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("404"); return; }
    const mime = mimeOf(file);
    const range = req.headers.range;
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range) || [];
      let start = m[1] ? parseInt(m[1], 10) : 0;
      let end = m[2] ? parseInt(m[2], 10) : st.size - 1;
      if (isNaN(start) || start < 0) start = 0;
      if (isNaN(end) || end >= st.size) end = st.size - 1;
      if (start > end) {
        res.writeHead(416, { "content-range": `bytes */${st.size}` });
        return res.end();
      }
      res.writeHead(206, {
        "content-type": mime,
        "content-length": end - start + 1,
        "content-range": `bytes ${start}-${end}/${st.size}`,
        "accept-ranges": "bytes",
        "cache-control": "no-cache"
      });
      fs.createReadStream(file, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { "content-type": mime, "content-length": st.size, "accept-ranges": "bytes" });
      fs.createReadStream(file).pipe(res);
    }
  });
}

/** 返回 true 表示这个请求已被影视模块处理 */
async function handleVideo(u, req, res) {
  ensureDirs();

  if (u.pathname === "/json/video/home") {
    res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    res.end(JSON.stringify(homePayload()));
    return true;
  }

  if (u.pathname === "/json/video/item") {
    const id = u.searchParams.get("id") || "";
    const it = withSource(catalog()).find(x => x.id === id);
    res.writeHead(it ? 200 : 404, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    res.end(JSON.stringify(it ? { ok: true, item: it } : { ok: false, error: "没有这部片" }));
    return true;
  }

  if (u.pathname === "/json/video/media") {
    res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    res.end(JSON.stringify({ ok: true, media: localMedia(), dir: MEDIA }));
    return true;
  }

  if (u.pathname.startsWith("/media/")) {
    serveMedia(req, res, u.pathname.slice(7));
    return true;
  }

  return false;
}

module.exports = { handleVideo, homePayload, catalog, localMedia, MEDIA, CATALOG_FILE };
