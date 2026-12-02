const { spawn } = require('child_process');
const http = require('http');
const WebSocket = require('ws');
const fs = require('fs');
const PORT = 9421;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const edge = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', [
  '--headless=new','--remote-debugging-port='+PORT,'--user-data-dir='+process.env.TEMP+'\\edge-t'+Date.now(),
  '--window-size=1600,900','--no-first-run','--disable-gpu','--autoplay-policy=no-user-gesture-required','about:blank'], { stdio:'ignore' });
function getJSON(p){ return new Promise((res,rej)=>{ http.get({host:'127.0.0.1',port:PORT,path:p},r=>{let b='';r.on('data',d=>b+=d);r.on('end',()=>{try{res(JSON.parse(b));}catch(e){rej(e);}});}).on('error',rej); }); }
async function wait(){ for(let i=0;i<40;i++){ try{ const v=await getJSON('/json/version'); if(v.webSocketDebuggerUrl) return; }catch(e){} await sleep(300);} }
let id=1;
function conn(u){ const ws=new WebSocket(u); const p=new Map(); ws.on('message',m=>{const j=JSON.parse(m); if(j.id&&p.has(j.id)){p.get(j.id)(j);p.delete(j.id);}}); return new Promise(r=>ws.on('open',()=>r({send(method,params){const i=id++;ws.send(JSON.stringify({id:i,method,params:params||{}}));return new Promise(re=>p.set(i,re));},close(){ws.close();}}))); }
async function ev(c,e){ const r=await c.send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true}); if(r.error){console.log('CDPERR',JSON.stringify(r.error));return null;} if(r.result&&r.result.exceptionDetails){console.log('JSERR',r.result.exceptionDetails.text);return null;} return r.result&&r.result.result?r.result.result.value:null; }
async function key(c,k,hold){ const code={ArrowUp:38,ArrowDown:40,ArrowLeft:37,ArrowRight:39,Enter:13,Escape:27}[k];
  await c.send('Input.dispatchKeyEvent',{type:'rawKeyDown',key:k,windowsVirtualKeyCode:code,nativeVirtualKeyCode:code}); await sleep(hold||40);
  await c.send('Input.dispatchKeyEvent',{type:'keyUp',key:k,windowsVirtualKeyCode:code,nativeVirtualKeyCode:code}); await sleep(230); }
async function shot(c,n){ const r=await c.send('Page.captureScreenshot',{format:'png'}); fs.writeFileSync(n,Buffer.from(r.result.data,'base64')); console.log('shot',n); }
(async()=>{
try{
  await wait(); let page=null;
  for(let i=0;i<30&&!page;i++){ try{ const l=await getJSON('/json/list'); page=l.find(t=>t.type==='page'); }catch(e){} if(!page) await sleep(300); }
  const c=await conn(page.webSocketDebuggerUrl);
  await c.send('Page.enable');
  await c.send('Page.navigate',{url:'http://127.0.0.1:8787/?t='+Date.now()});
  await sleep(2600);
  console.log('folder tile', await ev(c, `JSON.stringify({has:focusables.some(f=>f.el.dataset.name==='系统应用'), n:focusables.length, plate:[...document.querySelectorAll('#plate .tile')].length, mini:document.querySelector('.tile.folder .mini')?.children.length})`));

  await ev(c, `setFocus(focusables.findIndex(f=>f.el.dataset.name==='系统应用'),true)`);
  await key(c,'Enter');
  await sleep(400);
  console.log('folder open', await ev(c, `JSON.stringify({open:folderOpen, n:folderList.length, title:document.getElementById('fTitle').textContent, focused:document.querySelector('#folder .tile.focused')?.dataset.name})`));
  await shot(c,'C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/shot-folder.png');
  await key(c,'ArrowRight'); await key(c,'ArrowDown');
  console.log('folder nav', await ev(c, `JSON.stringify({idx:folderIdx, name:folderList[folderIdx].app.name})`));
  await key(c,'Escape'); await sleep(400);
  console.log('folder closed', await ev(c, `folderOpen`));

  // 长按菜单 → 更换图标
  await ev(c, `setFocus(focusables.findIndex(f=>f.el.dataset.name==='哔哩哔哩'),true)`);
  await key(c,'Enter',800);
  console.log('menu', await ev(c, `JSON.stringify({open:menuOpen, n:document.querySelectorAll('#menu .mItem').length, title:document.getElementById('menuTitle').textContent})`));
  await key(c,'ArrowDown'); await key(c,'ArrowDown');
  await key(c,'Enter');
  await sleep(400);
  console.log('icons', await ev(c, `JSON.stringify({open:iconsOpen, n:iconsList.length, title:document.getElementById('iconsTitle').textContent, on:iconsIdx})`));
  await shot(c,'C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/shot-icons.png');
  await key(c,'ArrowRight'); await key(c,'Enter');
  await sleep(500);
  console.log('icon applied', await ev(c, `JSON.stringify({ov:ART_OVERRIDES['哔哩哔哩'], open:iconsOpen, bg:document.querySelector('[data-name="哔哩哔哩"] .art')?.style.background})`));
  await shot(c,'C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/shot-icon-applied.png');

  // 手机整理二维码
  await ev(c, `openPhone()`);
  await sleep(900);
  console.log('phone', await ev(c, `JSON.stringify({open:phoneOpen, url:document.getElementById('phoneUrl').textContent, src:document.getElementById('qrImg').getAttribute('src')})`));
  await shot(c,'C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/shot-phone.png');
  await key(c,'Escape');

  // 手机改排列 → 电视轮询生效
  const before = await ev(c, `focusables[0].el.dataset.name`);
  await ev(c, `fetch('/json/layout',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({order:['Aerial','HDMI 1'],hidden:['天气'],renames:{'Netflix':'网飞'}})}).then(r=>r.json())`);
  await sleep(5200);
  const after = await ev(c, `JSON.stringify({first:focusables[0].el.dataset.name, hasWeather:focusables.some(f=>f.el.dataset.name==='天气'), netflixName:[...document.querySelectorAll('.tile')].find(t=>t.dataset.name==='Netflix')?.querySelector('.name')?.textContent})`);
  console.log('layout sync', before, '->', after);
  await shot(c,'C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/shot-layout-sync.png');

  // 屏保：照片 / 航拍
  await ev(c, `SETTINGS.saverSec=2; SETTINGS.saverSource='photos'; saveSettings(); scheduleIdle();`);
  await sleep(3200);
  console.log('saver photos', await ev(c, `JSON.stringify({open:saverOpen, img:document.getElementById('sPhoto').getAttribute('src'), show:document.getElementById('sPhoto').classList.contains('show')})`));
  await shot(c,'C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/shot-saver-photo.png');
  await key(c,'ArrowRight');
  await sleep(500);
  console.log('saver closed', await ev(c, `JSON.stringify({open:saverOpen, paused:document.getElementById('sVideo').paused})`));

  await ev(c, `closeSaver(); SETTINGS.saverSource='aerial'; saveSettings(); openSaver();`);
  await sleep(5000);
  console.log('saver aerial', await ev(c, `JSON.stringify({src:document.getElementById('sVideo').currentSrc, ready:document.getElementById('sVideo').readyState, paused:document.getElementById('sVideo').paused, err:document.getElementById('sVideo').error?.code||0, photo:document.getElementById('sPhoto').classList.contains('show')})`));
  await shot(c,'C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/shot-saver-aerial.png');
  await ev(c, `closeSaver(); SETTINGS.saverSec=60; SETTINGS.saverSource='photos'; saveSettings(); scheduleIdle();`);
  await c.close();
}catch(e){ console.error('ERR',e.message); }
finally{ edge.kill(); await sleep(300); process.exit(0); }
})();
