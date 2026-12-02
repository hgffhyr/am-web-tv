/* 最小 PNG 解码器：只处理 8bit、非隔行、colorType 2/6（RGB / RGBA）。
   只为诊断脚本算帧间差异用，不追求通用。 */
const zlib = require("zlib");

function decode(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error("不是 PNG");
  let p = 8, w = 0, h = 0, depth = 0, ctype = 0, idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p);
    const type = buf.toString("ascii", p + 4, p + 8);
    const data = buf.slice(p + 8, p + 8 + len);
    if (type === "IHDR") {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      depth = data[8]; ctype = data[9];
      if (data[12] !== 0) throw new Error("不支持隔行 PNG");
    } else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    p += 12 + len;
  }
  if (depth !== 8) throw new Error("只支持 8bit，收到 " + depth);
  const ch = ctype === 6 ? 4 : ctype === 2 ? 3 : 0;
  if (!ch) throw new Error("只支持 RGB/RGBA，收到 colorType " + ctype);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * ch;
  const out = Buffer.alloc(w * h * ch);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const ft = raw[y * (stride + 1)];
    const line = raw.slice(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride);
    const cur = Buffer.from(line);
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? cur[x - ch] : 0;
      const b = prev[x];
      const c = x >= ch ? prev[x - ch] : 0;
      let v = cur[x];
      if (ft === 1) v += a;
      else if (ft === 2) v += b;
      else if (ft === 3) v += (a + b) >> 1;
      else if (ft === 4) {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
      }
      cur[x] = v & 255;
    }
    cur.copy(out, y * stride);
    prev = cur;
  }
  return { w, h, ch, data: out };
}

/* 把图缩成 NxN 的平均色网格，用来比较两张图"看起来像不像" */
function grid(img, n = 12) {
  const { w, h, ch, data } = img;
  const g = [];
  for (let gy = 0; gy < n; gy++) for (let gx = 0; gx < n; gx++) {
    let r = 0, gg = 0, b = 0, cnt = 0;
    const x0 = Math.floor(gx * w / n), x1 = Math.floor((gx + 1) * w / n);
    const y0 = Math.floor(gy * h / n), y1 = Math.floor((gy + 1) * h / n);
    for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) {
      const i = (y * w + x) * ch;
      r += data[i]; gg += data[i + 1]; b += data[i + 2]; cnt++;
    }
    g.push([r / cnt, gg / cnt, b / cnt]);
  }
  return g;
}
function dist(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    s += Math.abs(a[i][0] - b[i][0]) + Math.abs(a[i][1] - b[i][1]) + Math.abs(a[i][2] - b[i][2]);
  }
  return s / a.length / 3;   // 0~255 的平均通道差
}
function lum(img) {
  const { w, h, ch, data } = img;
  let s = 0, n = 0;
  for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) {
    const i = (y * w + x) * ch;
    s += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]; n++;
  }
  return s / n;
}

module.exports = { decode, grid, dist, lum };
