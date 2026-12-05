/* Apple TV 去广告单元测试：TS 分片头识别 + m3u8 剔除 */
const fs = require("fs");
const path = require("path");
const { probeSegmentHead, findAdRuns } = require("../appletv-adscan");
const { __test } = require("../appletv-source");

const results = [];
function ok(name, cond, extra) {
  results.push({ name, pass: !!cond, extra });
  console.log((cond ? "PASS " : "FAIL ") + name + (extra != null ? "  " + JSON.stringify(extra) : ""));
}

function fakeProbes(n, adFrom, adTo) {
  const arr = [];
  for (let i = 0; i < n; i++) {
    const ad = i >= adFrom && i <= adTo;
    arr.push({
      i,
      start: i * 4,
      dur: 4,
      pts: ad ? 1.48 + (i - adFrom) * 4 : (i < adFrom ? i * 4 : (adTo + 1) * 4 + (i - adTo - 1) * 4 - 13.72),
      sps: ad ? "ad-sps" : "main-sps"
    });
  }
  /* 广告结束后回到正片时间轴：接在广告前的位置，不接广告时长 */
  for (let i = adTo + 1; i < n; i++) arr[i].pts = adFrom * 4 + 0.04 + (i - adTo - 1) * 4;
  return arr;
}

const probes = fakeProbes(200, 135, 139);
const runs = findAdRuns(probes);
ok("识别连续 5 片硬插广告", runs.length === 1 && runs[0].from === 135 && runs[0].to === 139, runs);
ok("广告时长约 20 秒", runs.length === 1 && Math.abs(runs[0].duration - 20) < 0.1, runs[0] && runs[0].duration);

const normal = fakeProbes(200, -1, -1).map((p) => ({ ...p, sps: "main-sps" }));
normal[50].sps = "alt-sps";
normal[50].pts = normal[49].pts + 4;
normal[51].pts = normal[50].pts + 4;
ok("SPS 变化但 PTS 连续不误判", findAdRuns(normal).length === 0);

const adMain = fs.readFileSync(path.join(__dirname, "fixtures", "ts-main-head.ts"));
const adHead = fs.readFileSync(path.join(__dirname, "fixtures", "ts-ad-head.ts"));
const pm = probeSegmentHead(adMain);
const pa = probeSegmentHead(adHead);
ok("正片分片头 PTS/SPS", pm && Math.abs(pm.pts - 538.04) < 0.05 && /^h264:640028/.test(pm.sps || ""), pm);
ok("广告分片头 PTS/SPS", pa && Math.abs(pa.pts - 1.48) < 0.05 && /^h264:64001f/.test(pa.sps || ""), pa);

const playlist = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-TARGETDURATION:4
#EXTINF:4,
https://cdn.test/main-1.ts
#EXTINF:4,
https://cdn.test/ad-1.ts
#EXTINF:4,
https://cdn.test/ad-2.ts
#EXTINF:4,
https://cdn.test/main-2.ts
#EXT-X-ENDLIST`;
const out = __test.rewritePlaylist(playlist, "https://cdn.test/index.m3u8", new Set([1, 2]));
ok("剔除广告分片后保留正片", (out.match(/#EXTINF/g) || []).length === 2 && !/ad-[12]\.ts/.test(out), { extinf: (out.match(/#EXTINF/g) || []).length });
ok("广告断点补 DISCONTINUITY", /#EXT-X-DISCONTINUITY/.test(out));
ok("分片地址改写为同源代理", (out.match(/\/json\/appletv\/seg\?u=/g) || []).length === 2);

const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} 通过`);
process.exit(failed ? 1 : 0);
