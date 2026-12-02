const { spawn } = require('child_process');
const http = require('http');
const WebSocket = require('ws');
const fs = require('fs');
const PORT = 9414;
const URL0 = 'http://127.0.0.1:8787/?t=' + Date.now();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const edge = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', [
  '--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + process.env.TEMP + '\\edge-t' + Date.now(),
  '--window-size=1600,900', '--no-first-run', '--disable-gpu', 'about:blank'
], { stdio: 'ignore' });
function getJSON(path){ return new Promise((res, rej) => { http.get({ host:'127.0.0.1', port:PORT, path }, r => { let b=''; r.on('data',d=>b+=d); r.on('end',()=>{ try{res(JSON.parse(b));}catch(e){rej(e);} }); }).on('error', rej); }); }
async function waitVer(){ for (let i=0;i<40;i++){ try{ const v=await getJSON('/json/version'); if(v.webSocketDebuggerUrl) return v; }catch(e){} await sleep(300);} throw new Error('no devtools'); }
let id = 1;
function conn(url){ const ws = new WebSocket(url); const pend = new Map(); ws.on('message', m => { const j = JSON.parse(m); if (j.id && pend.has(j.id)) { pend.get(j.id)(j); pend.delete(j.id); } }); return new Promise(r => ws.on('open', () => r({ send(method, params){ const i=id++; ws.send(JSON.stringify({id:i,method,params:params||{}})); return new Promise(re=>pend.set(i,re)); }, close(){ ws.close(); } }))); }
async function ev(c, expr){ const r = await c.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.error){ console.log('CDPERR', JSON.stringify(r.error)); return null; } if (r.result && r.result.exceptionDetails){ console.log('JSERR', r.result.exceptionDetails.text); return null; } return r.result && r.result.result ? r.result.result.value : null; }
async function key(c, k, hold){
  const code = { ArrowUp:38, ArrowDown:40, ArrowLeft:37, ArrowRight:39, Enter:13, Escape:27 }[k];
  await c.send('Input.dispatchKeyEvent', { type:'rawKeyDown', key:k, windowsVirtualKeyCode:code, nativeVirtualKeyCode:code });
  await sleep(hold || 40);
  await c.send('Input.dispatchKeyEvent', { type:'keyUp', key:k, windowsVirtualKeyCode:code, nativeVirtualKeyCode:code });
  await sleep(180);
}
async function shot(c, name){ const r = await c.send('Page.captureScreenshot', { format:'png' }); fs.writeFileSync(name, Buffer.from(r.result.data, 'base64')); console.log('shot', name); }
(async () => {
  try{
    await waitVer();
    let page = null;
    for (let i=0;i<30 && !page;i++){ try{ const l = await getJSON('/json/list'); page = l.find(t=>t.type==='page'); }catch(e){} if(!page) await sleep(300); }
    const c = await conn(page.webSocketDebuggerUrl);
    await c.send('Page.enable');
    await c.send('Page.navigate', { url: URL0 });
    await sleep(2400);
    await ev(c, `SETTINGS.cols=5;SETTINGS.rows=1;saveSettings();build();setFocus(0,true);layout();`);

    await key(c, 'ArrowUp');
    await shot(c, 'C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/shot-cc.png');
    console.log('cc rect', await ev(c, `JSON.stringify(document.getElementById('cc').getBoundingClientRect())`));

    await key(c,'ArrowDown'); await key(c,'ArrowDown'); await key(c,'ArrowDown'); await key(c,'Enter');
    await sleep(400);
    console.log('pers fit', await ev(c, `JSON.stringify({panel:document.getElementById('pers').querySelector('.panel').getBoundingClientRect(), listH:document.getElementById('persList').scrollHeight, rows:document.getElementById('persList').children.length, last:document.getElementById('persList').lastElementChild.textContent})`));
    await shot(c, 'C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/shot-pers.png');
    await key(c,'ArrowDown'); await key(c,'ArrowDown');
    console.log('clock row', await ev(c, `persIdx`));
    await key(c,'ArrowRight');
    console.log('clockBig', await ev(c, `JSON.stringify({big:SETTINGS.clockBig, cls:document.getElementById('tv').className})`));
    await key(c,'Escape'); await key(c,'Escape'); await sleep(400);

    // 长按菜单
    await ev(c, `setFocus(1,true)`);
    await key(c, 'Enter', 900);
    await sleep(300);
    console.log('menu', await ev(c, `JSON.stringify({open:menuOpen, cls:document.getElementById('menu').classList.contains('open'), title:document.getElementById('menuTitle').textContent})`));
    await shot(c, 'C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/shot-menu.png');
    await key(c,'Escape');

    // 闲置 10 秒壁纸开始动
    await sleep(11000);
    console.log('drift', await ev(c, `JSON.stringify({drift:document.getElementById('tv').classList.contains('wallDrift'), hold:document.getElementById('tv').classList.contains('wallHold')})`));
    await key(c,'ArrowRight');
    await sleep(200);
    console.log('frozen', await ev(c, `JSON.stringify({drift:document.getElementById('tv').classList.contains('wallDrift'), hold:document.getElementById('tv').classList.contains('wallHold'), tr:getComputedStyle(document.querySelector('.wall')).transform})`));

    // 屏保 3 秒
    await ev(c, `SETTINGS.saverSec=3; saveSettings(); scheduleIdle();`);
    await sleep(4200);
    console.log('saver', await ev(c, `JSON.stringify({open:saverOpen, cls:document.getElementById('saver').classList.contains('open'), t:document.getElementById('sTime').textContent})`));
    await shot(c, 'C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/shot-saver.png');
    await key(c,'ArrowRight');
    console.log('saver closed', await ev(c, `saverOpen`));
    await ev(c, `SETTINGS.saverSec=60; saveSettings(); scheduleIdle();`);
    await c.close();
  } catch(e){ console.error('ERR', e.message); }
  finally { edge.kill(); await sleep(300); process.exit(0); }
})();
