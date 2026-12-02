const { spawn } = require('child_process');
const http = require('http');
const WebSocket = require('ws');
const fs = require('fs');
const PORT = 9432;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const edge = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', [
  '--headless=new','--remote-debugging-port='+PORT,'--user-data-dir='+process.env.TEMP+'\\edge-t'+Date.now(),
  '--window-size=1600,900','--no-first-run','--disable-gpu','about:blank'], { stdio:'ignore' });
function getJSON(p){ return new Promise((res,rej)=>{ http.get({host:'127.0.0.1',port:PORT,path:p},r=>{let b='';r.on('data',d=>b+=d);r.on('end',()=>{try{res(JSON.parse(b));}catch(e){rej(e);}});}).on('error',rej); }); }
async function wait(){ for(let i=0;i<40;i++){ try{ const v=await getJSON('/json/version'); if(v.webSocketDebuggerUrl) return; }catch(e){} await sleep(300);} }
let id=1;
function conn(u){ const ws=new WebSocket(u); const p=new Map(); ws.on('message',m=>{const j=JSON.parse(m); if(j.id&&p.has(j.id)){p.get(j.id)(j);p.delete(j.id);}}); return new Promise(r=>ws.on('open',()=>r({send(method,params){const i=id++;ws.send(JSON.stringify({id:i,method,params:params||{}}));return new Promise(re=>p.set(i,re));},close(){ws.close();}}))); }
async function ev(c,e){ const r=await c.send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true}); if(r.error){console.log('CDPERR',JSON.stringify(r.error));return null;} if(r.result&&r.result.exceptionDetails){console.log('JSERR',r.result.exceptionDetails.text);return null;} return r.result&&r.result.result?r.result.result.value:null; }
async function key(c,k,gap){ const code={ArrowUp:38,ArrowDown:40,ArrowLeft:37,ArrowRight:39,Enter:13,Escape:27}[k];
  await c.send('Input.dispatchKeyEvent',{type:'rawKeyDown',key:k,windowsVirtualKeyCode:code,nativeVirtualKeyCode:code}); await sleep(20);
  await c.send('Input.dispatchKeyEvent',{type:'keyUp',key:k,windowsVirtualKeyCode:code,nativeVirtualKeyCode:code}); await sleep(gap||240); }
const S = c => ev(c, `JSON.stringify((function(){var f=document.querySelector('.card.focus,.trow.focus,.tab.focus');var i=document.getElementById('inner');return {row:f&&f.dataset.row,col:f&&f.dataset.col,t:(f&&f.textContent||'').trim().slice(0,8),ty:i&&i.dataset.ty,n:document.querySelectorAll('.focus').length};})())`);
async function shot(c,n){ const r=await c.send('Page.captureScreenshot',{format:'png'}); fs.writeFileSync(n,Buffer.from(r.result.data,'base64')); console.log('shot',n); }
(async()=>{
try{
  await wait(); let page=null;
  for(let i=0;i<30&&!page;i++){ try{ const l=await getJSON('/json/list'); page=l.find(t=>t.type==='page'); }catch(e){} if(!page) await sleep(300); }
  const c=await conn(page.webSocketDebuggerUrl);
  await c.send('Page.enable');
  await c.send('Page.navigate',{url:'http://127.0.0.1:8787/music?t='+Date.now()});
  await sleep(3000);
  // 快速连按 ↓ 6 次（模拟遥控器连续键）
  for (let i=0;i<6;i++){ await key(c,'ArrowDown',80); console.log('fast down'+i, await S(c)); }
  await sleep(500);
  await shot(c,'C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/shot-music-down.png');
  // 连按 ↑ 回顶部
  for (let i=0;i<8;i++){ await key(c,'ArrowUp',90); }
  await sleep(400);
  console.log('after ups', await S(c));
  await shot(c,'C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/shot-music-up.png');
  // 回到第一排，横向连按 8 次
  await key(c,'ArrowDown');
  for (let i=0;i<8;i++){ await key(c,'ArrowRight',90); }
  await sleep(400);
  console.log('after rights', await S(c));
  await shot(c,'C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/shot-music-right.png');
  // 真实移动鼠标到某张卡上，应该跟着走
  await c.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:600,y:420});
  await sleep(60);
  await c.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:610,y:425});
  await sleep(350);
  console.log('after hover', await S(c));
  await c.close();
}catch(e){ console.error('ERR',e.message); }
finally{ edge.kill(); await sleep(300); process.exit(0); }
})();
