const { spawn } = require('child_process');
const http = require('http');
const WebSocket = require('ws');

const PORT = 9413;
const URL0 = 'http://127.0.0.1:8787/?t=' + Date.now();
const sleep = ms => new Promise(r => setTimeout(r, ms));

const edge = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', [
  '--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + process.env.TEMP + '\\edge-t' + Date.now(),
  '--window-size=1600,900', '--no-first-run', '--disable-gpu', 'about:blank'
], { stdio: 'ignore' });

function getJSON(path){
  return new Promise((res, rej) => {
    http.get({ host: '127.0.0.1', port: PORT, path }, r => {
      let b = ''; r.on('data', d => b += d); r.on('end', () => { try { res(JSON.parse(b)); } catch(e){ rej(e); } });
    }).on('error', rej);
  });
}
async function waitVer(){
  for (let i = 0; i < 40; i++){
    try { const v = await getJSON('/json/version'); if (v.webSocketDebuggerUrl) return v; } catch(e){}
    await sleep(300);
  }
  throw new Error('no devtools');
}
let id = 1;
function conn(url){
  const ws = new WebSocket(url);
  const pend = new Map();
  ws.on('message', m => {
    const j = JSON.parse(m);
    if (j.id && pend.has(j.id)) { pend.get(j.id)(j); pend.delete(j.id); }
  });
  return new Promise(r => ws.on('open', () => r({
    send(method, params){ const i = id++; ws.send(JSON.stringify({ id: i, method, params: params || {} })); return new Promise(re => pend.set(i, re)); },
    close(){ ws.close(); }
  })));
}
async function evaluate(c, expr){
  const r = await c.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.error) { console.log('CDPERR', JSON.stringify(r.error)); return null; }
  if (r.result && r.result.exceptionDetails) { console.log('JSERR', JSON.stringify(r.result.exceptionDetails.text)); return null; }
  return r.result && r.result.result ? r.result.result.value : null;
}
async function key(c, k){
  const code = { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Enter: 13, Escape: 27 }[k];
  const vk = code;
  await c.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await sleep(40);
  await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await sleep(160);
}
async function shot(c, name){
  const r = await c.send('Page.captureScreenshot', { format: 'png' });
  require('fs').writeFileSync(name, Buffer.from(r.result.data, 'base64'));
  console.log('shot', name);
}

(async () => {
  try {
    const v = await waitVer();
    let page = null;
    for (let i = 0; i < 30 && !page; i++){
      try { const list = await getJSON('/json/list'); page = list.find(t => t.type === 'page'); } catch(e){}
      if (!page) await sleep(300);
    }
    if (!page) throw new Error('no page target');
    const c = await conn(page.webSocketDebuggerUrl);
    await c.send('Page.enable');
    await c.send('Page.navigate', { url: URL0 });
    await sleep(2200);
    console.log('init', await evaluate(c, `JSON.stringify({n:focusables.length, cols:SETTINGS.cols, rows:SETTINGS.rows, tw:getComputedStyle(document.documentElement).getPropertyValue('--tw')})`));

    await key(c, 'ArrowUp');
    console.log('cc', await evaluate(c, `JSON.stringify({open:cc.classList.contains('open'), idx:ccIdx, time:document.getElementById('ccTime').textContent})`));
    await shot(c, 'C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/shot-cc.png');

    await key(c, 'ArrowDown'); await key(c, 'ArrowDown'); await key(c, 'ArrowDown');
    console.log('cc row', await evaluate(c, `ccIdx`));
    await key(c, 'Enter');
    await sleep(400);
    console.log('pers', await evaluate(c, `JSON.stringify({open:persOpen, cls:document.getElementById('pers').classList.contains('open'), rows:PERS_ROWS.length})`));
    await shot(c, 'C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/shot-pers.png');

    await key(c, 'ArrowDown');
    await key(c, 'ArrowRight');
    await sleep(400);
    console.log('cols now', await evaluate(c, `JSON.stringify({cols:SETTINGS.cols, n:focusables.length, tw:getComputedStyle(document.documentElement).getPropertyValue('--tw'), focus:document.querySelector('.tile.focused')?.dataset.name})`));
    await shot(c, 'C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/shot-pers6.png');

    await key(c, 'Escape'); await key(c, 'Escape');
    await sleep(300);
    console.log('closed', await evaluate(c, `JSON.stringify({pers:persOpen, cc:ccOpen})`));
    await c.close();
  } catch (e) {
    console.error('ERR', e.message);
  } finally {
    edge.kill();
    await sleep(300);
    process.exit(0);
  }
})();
