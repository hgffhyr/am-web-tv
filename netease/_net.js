const https = require('https');
const url = 'https://sylvan.apple.com/Videos/comp_CH_C002_C005_PSNK_v05_SDR_PS_FINAL_20180709_SDR_2K_AVC.mov';
function head(u, insecure){
  return new Promise(res => {
    const req = https.request(u, { method: 'HEAD', rejectUnauthorized: !insecure, timeout: 15000 }, r => {
      res({ status: r.statusCode, type: r.headers['content-type'], len: r.headers['content-length'] });
      r.resume();
    });
    req.on('error', e => res({ err: e.code || e.message }));
    req.on('timeout', () => { req.destroy(); res({ err: 'timeout' }); });
    req.end();
  });
}
(async () => {
  console.log('strict', await head(url, false));
  console.log('insecure', await head(url, true));
})();
