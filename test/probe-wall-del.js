/* 手机端删壁纸：接口只删自己上传的；界面卡片上有 ✕
   用法：node test/probe-wall-del.js */
const cdp = require("./cdp");
const fs = require("fs");
const path = require("path");
const BASE = process.env.BASE || "http://127.0.0.1:8787";
const post = (url, body) => fetch(BASE + url, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body)
}).then(r => r.json());

(async () => {
  const st = await (await fetch(BASE + "/json/state", { cache: "no-store" })).json();
  const phone = st.phone;
  const orig = { wallMode: st.settings.wallMode, wallSrc: st.settings.wallSrc };
  console.log("phone:", phone, "| 原始壁纸:", orig.wallMode, orig.wallSrc);

  const jpg = fs.readFileSync(path.join(__dirname, "..", "public", "walls", "aerial-1.jpg"));
  const up = await (await fetch(BASE + phone + "api/upload?name=probe.jpg", { method: "POST", body: jpg })).json();
  console.log("1) 上传:", up.ok, up.src, "→ 当前壁纸:", up.settings.wallSrc);

  const bad = await post(phone + "api/wall/delete", { src: "/walls/aerial-1.jpg" });
  console.log("2) 删内置壁纸:", bad.ok, bad.error || "");

  const del = await post(phone + "api/wall/delete", { src: up.src });
  console.log("3) 删自己传的:", del.ok, "| 我的剩", (del.walls || []).filter(w => w.own).length,
    "| 当前壁纸回落:", del.settings.wallMode, del.settings.wallSrc);

  /* 再传一张，留着给界面截图看 ✕ */
  const up2 = await (await fetch(BASE + phone + "api/upload?name=probe2.jpg", { method: "POST", body: jpg })).json();
  console.log("4) 再传一张用于截图:", up2.src);

  const b = cdp.launch(BASE + phone, { width: 400, height: 860 });
  const c = await cdp.connect();
  await cdp.sleep(3400);
  await cdp.evalJS(c, "document.querySelector('nav button[data-go=looks]').click()");
  await cdp.sleep(1200);
  const info = await cdp.evalJS(c, `(() => {
    const ws = [...document.querySelectorAll('#walls .w')];
    return { cards: ws.length, dels: document.querySelectorAll('#walls .del').length };
  })()`);
  console.log("5) 界面:", JSON.stringify(info));
  await cdp.shot(c, "out/view/phone-wall-del.png");
  b.proc.kill();

  await post(phone + "api/wall/delete", { src: up2.src });
  await post(phone + "api/settings", orig);
  const back = await (await fetch(BASE + "/json/state", { cache: "no-store" })).json();
  console.log("6) 收尾恢复:", back.settings.wallMode, back.settings.wallSrc,
    "| 我的壁纸剩", back.walls.filter(w => w.own).length);
})();
