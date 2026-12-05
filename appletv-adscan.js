/* =========================================================================
   Apple TV · 分片头广告识别
   - 站点会把广告直接拼进 TS 分片：表现为 PTS 回到 0 附近 + 视频 SPS/分辨率变化
   - 只读每个分片前 16KB，不下载整片；用于服务端预扫描后从清单剔除
   - 识别条件保守：连续至少 2 个分片、总时长 ≥ 5 秒，且广告前后 PTS 能接回正片
   ========================================================================= */
"use strict";

function readPts(b, o) {
  return ((b[o] & 0x0e) * 536870912) + ((b[o + 1] & 0xff) << 22) + ((b[o + 2] & 0xfe) << 14) + ((b[o + 3] & 0xff) << 7) + ((b[o + 4] & 0xfe) >> 1);
}
function psiSection(payload) {
  const start = payload[0] + 1;
  if (start + 3 > payload.length) return null;
  const len = ((payload[start + 1] & 0x0f) << 8) | payload[start + 2];
  if (start + 3 + len > payload.length) return null;
  return payload.subarray(start, start + 3 + len);
}
function findSps(buf) {
  /* H.264: 00 00 01 67；HEVC: 00 00 01 42（SPS 类型 33） */
  for (let i = 0; i + 8 < buf.length; i++) {
    if (buf[i] !== 0 || buf[i + 1] !== 0 || buf[i + 2] !== 1) continue;
    const h = buf[i + 3];
    if (h === 0x67) return "h264:" + buf.subarray(i + 4, Math.min(i + 36, buf.length)).toString("hex");
    if (h === 0x42) return "hevc:" + buf.subarray(i + 4, Math.min(i + 44, buf.length)).toString("hex");
  }
  return null;
}

/**
 * 读 TS 分片头，取首个视频 PTS（秒）和 SPS 指纹。
 * @param {Buffer} buf 分片前 16KB 左右
 * @returns {{pts:number|null, sps:string|null, videoPid:number|null}}
 */
function probeSegmentHead(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 188 || buf[0] !== 0x47) return { pts: null, sps: null, videoPid: null };
  let pmtPid = null;
  let videoPid = null;
  let pts = null;
  const videoBytes = [];
  let videoLen = 0;

  for (let off = 0; off + 188 <= buf.length; off += 188) {
    if (buf[off] !== 0x47) continue;
    const pid = ((buf[off + 1] & 0x1f) << 8) | buf[off + 2];
    const pusi = !!(buf[off + 1] & 0x40);
    const afc = (buf[off + 3] >> 4) & 3;
    let p = off + 4;
    if (afc & 2) p += 1 + buf[p];
    if (!(afc & 1) || p >= off + 188) continue;
    const payload = buf.subarray(p, off + 188);

    if (pid === 0 && pusi) {
      const sec = psiSection(payload);
      if (sec && sec[0] === 0x00) pmtPid = ((sec[10] & 0x1f) << 8) | sec[11];
    } else if (pmtPid != null && pid === pmtPid && pusi) {
      const sec = psiSection(payload);
      if (sec && sec[0] === 0x02) {
        const pinfoLen = ((sec[10] & 0x0f) << 8) | sec[11];
        let q = 12 + pinfoLen;
        while (q + 5 <= sec.length - 4) {
          const type = sec[q];
          const epid = ((sec[q + 1] & 0x1f) << 8) | sec[q + 2];
          const esLen = ((sec[q + 3] & 0x0f) << 8) | sec[q + 4];
          if (!videoPid && (type === 0x1b || type === 0x24 || type === 0x01 || type === 0x02)) videoPid = epid;
          q += 5 + esLen;
        }
      }
    }

    if (pusi && payload[0] === 0 && payload[1] === 0 && payload[2] === 1) {
      const sid = payload[3];
      if (sid >= 0xe0 && sid <= 0xef) {
        if (!videoPid) videoPid = pid;
        if (pts == null && (payload[7] & 0x80)) pts = readPts(payload, 9) / 90000;
      }
    }
    if (videoPid != null && pid === videoPid && videoLen < 65536) {
      videoBytes.push(payload);
      videoLen += payload.length;
    }
  }

  return { pts, sps: findSps(Buffer.concat(videoBytes)), videoPid };
}

/**
 * 从探针序列识别硬插广告块。
 * @param {Array<{i:number, dur:number, pts:number|null, sps:string|null}>} probes
 * @returns {Array<{from:number,to:number,start:number,end:number,duration:number,sps:string}>}
 */
function findAdRuns(probes) {
  const freq = {};
  probes.forEach((p) => { if (p && p.sps && Number.isFinite(p.pts)) freq[p.sps] = (freq[p.sps] || 0) + 1; });
  const base = Object.entries(freq).sort((a, b) => b[1] - a[1])[0];
  if (!base || base[1] < 3) return [];
  const baseSps = base[0];

  const runs = [];
  let cur = null;
  const flush = () => {
    if (!cur) return;
    const first = cur.items[0], last = cur.items[cur.items.length - 1];
    const dur = cur.items.reduce((a, x) => a + (Number(x.dur) || 0), 0);
    const prev = probes[first.i - 1];
    const next = probes[last.i + 1];
    const prevEnd = prev && Number.isFinite(prev.pts) ? prev.pts + (Number(prev.dur) || 0) : null;
    const startReset = prevEnd == null ? first.pts < 5 : first.pts < prevEnd - 1;
    const nextStart = next && Number.isFinite(next.pts) ? next.pts : null;
    const atEnd = last.i + 1 >= probes.length;
    /* 渐进缓存时下一片可能还没到：等下一片缓存后再确认，避免只删到半个广告区间 */
    const endBack = nextStart != null ? nextStart > last.pts + (Number(last.dur) || 0) + 1 : atEnd;
    if (cur.items.length >= 2 && dur >= 5 && startReset && endBack) {
      runs.push({ from: first.i, to: last.i, start: first.i >= 0 ? cur.start : 0, end: cur.end, duration: +dur.toFixed(3), sps: baseSps === first.sps ? "" : first.sps });
    }
    cur = null;
  };

  probes.forEach((p, idx) => {
    const ad = p && p.sps && p.sps !== baseSps && Number.isFinite(p.pts);
    if (ad) {
      if (!cur) cur = { items: [], start: p.start || 0, end: 0 };
      cur.items.push(p);
      cur.start = Math.min(cur.start, p.start || 0);
      cur.end = Math.max(cur.end, (p.start || 0) + (Number(p.dur) || 0));
    } else {
      flush();
    }
  });
  flush();
  return runs;
}

module.exports = { probeSegmentHead, findAdRuns };
