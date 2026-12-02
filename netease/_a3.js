const { spawn } = require('child_process');
const http = require('http');
const WebSocket = require('ws');
const PORT = 9415;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const edge = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', [
  '--headless=new','--remote-debugging-port='+PORT,'--user-data-dir='+process.env.TEMP+'\\edge-t'+Date.now(),
  '--window-size=1600,900','--no-first-run','--disable-gpu','about:blank'], { stdio:'ignore' });
function getJSON(p){ return new Promise((res,rej)=>{ http.get({host:'127.0.0.1',port:PORT,path:p},r=>{let b='';r.on('data',d=>b+=d);r.on('end',()=>{try{res(JSON.parse(b));}catch(e){rej(e);}});}).on('error',rej); }); }
async function wait(){ for(let i=0;i<40;i++){ try{ const v=await getJSON('/json/version'); if(v.webSocketDebuggerUrl) return; }catch(e){} await sleep(300);} }
let id=1;
function conn(u){ const ws=new WebSocket(u); const p=new Map(); ws.on('message',m=>{const j=JSON.parse(m); if(j.id&&p.has(j.id)){p.get(j.id)(j);p.delete(j.id);}}); return new Promise(r=>ws.on('open',()=>r({send(method,params){const i=id++;ws.send(JSON.stringify({id:i,method,params:params||{}}));return new Promise(re=>p.set(i,re));},close(){ws.close();}}))); }
async function ev(c,e){ const r=await c.send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true}); if(r.error){console.log('CDPERR',JSON.stringify(r.error));return null;} if(r.result&&r.result.exceptionDetails){console.log('JSERR',r.result.exceptionDetails.text);return null;} return r.result&&r.result.result?r.result.result.value:null; }
async function key(c,k,hold){ const code={ArrowUp:38,ArrowDown:40,ArrowLeft:37,ArrowRight:39,Enter:13,Escape:27}[k];
  await c.send('Input.dispatchKeyEvent',{type:'rawKeyDown',key:k,windowsVirtualKeyCode:code,nativeVirtualKeyCode:code}); await sleep(hold||40);
  await c.send('Input.dispatchKeyEvent',{type:'keyUp',key:k,windowsVirtualKeyCode:code,nativeVirtualKeyCode:code}); await sleep(200); }
async function shot(c,n){ const r=await c.send('Page.captureScreenshot',{format:'png'}); require('fs').writeFileSync(n,Buffer.from(r.result.data,'base64')); console.log('shot',n); }
(async()=>{
try{
  await wait(); let page=null;
  for(let i=0;i<30&&!page;i++){ try{ const l=await getJSON('/json/list'); page=l.find(t=>t.type==='page'); }catch(e){} if(!page) await sleep(300); }
  const c=await conn(page.webSocketDebuggerUrl);
  await c.send('Page.enable');
  await c.send('Page.navigate',{url:'http://127.0.0.1:8787/?t='+Date.now()});
  await sleep(2500);
  console.log('geom', await ev(c, `JSON.stringify({u:getComputedStyle(document.documentElement).getPropertyValue('--u'),tw:getComputedStyle(document.documentElement).getPropertyValue('--tw'),th:getComputedStyle(document.documentElement).getPropertyValue('--th'),cols:SETTINGS.cols,rows:SETTINGS.rows,plate:document.getElementById('plate').getBoundingClientRect(),wrap:document.getElementById('gridWrap').getBoundingClientRect(),focus:document.querySelector('.tile.focused')?.dataset.name,row:focusables[focusIdx].row})`));

  await ev(c, `SETTINGS.cols=6;SETTINGS.rows=2;build();setFocus(0,true);layout();`);
  await sleep(600);
  await shot(c,'C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/shot-6x2.png');
  console.log('6x2', await ev(c, `JSON.stringify({plate:document.getElementById('plate').getBoundingClientRect(),wrap:document.getElementById('gridWrap').getBoundingClientRect(),n:focusables.length})`));
  await key(c,'ArrowDown');
  await shot(c,'C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/shot-6x2-grid.png');
  console.log('down', await ev(c, `JSON.stringify({row:focusables[focusIdx].row,grid:document.getElementById('grid').style.transform})`));

  await ev(c, `SETTINGS.cols=5;SETTINGS.rows=1;build();setFocus(0,true);layout();`);
  await sleep(500);
  await key(c,'ArrowUp');
  console.log('cc h', await ev(c, `JSON.stringify(document.getElementById('cc').getBoundingClientRect())`));
  await shot(c,'C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/shot-cc.png');
  await key(c,'Escape');
  await ev(c,`setFocus(1,true);openMenu(focusables[1].el)`);
  await sleep(300);
  await shot(c,'C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/shot-menu.png');
  await c.close();
}catch(e){ console.error('ERR',e.message); }
finally{ edge.kill(); await sleep(300); process.exit(0); }
})();
