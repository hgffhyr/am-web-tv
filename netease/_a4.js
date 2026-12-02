const { spawn } = require('child_process');
const http = require('http');
const WebSocket = require('ws');
const PORT = 9416;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const edge = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', [
  '--headless=new','--remote-debugging-port='+PORT,'--user-data-dir='+process.env.TEMP+'\\edge-t'+Date.now(),
  '--window-size=1600,900','--no-first-run','--disable-gpu','about:blank'], { stdio:'ignore' });
function getJSON(p){ return new Promise((res,rej)=>{ http.get({host:'127.0.0.1',port:PORT,path:p},r=>{let b='';r.on('data',d=>b+=d);r.on('end',()=>{try{res(JSON.parse(b));}catch(e){rej(e);}});}).on('error',rej); }); }
async function wait(){ for(let i=0;i<40;i++){ try{ const v=await getJSON('/json/version'); if(v.webSocketDebuggerUrl) return; }catch(e){} await sleep(300);} }
let id=1;
function conn(u){ const ws=new WebSocket(u); const p=new Map(); ws.on('message',m=>{const j=JSON.parse(m); if(j.id&&p.has(j.id)){p.get(j.id)(j);p.delete(j.id);}}); return new Promise(r=>ws.on('open',()=>r({send(method,params){const i=id++;ws.send(JSON.stringify({id:i,method,params:params||{}}));return new Promise(re=>p.set(i,re));},close(){ws.close();}}))); }
async function ev(c,e){ const r=await c.send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true}); if(r.error){console.log('CDPERR',JSON.stringify(r.error));return null;} if(r.result&&r.result.exceptionDetails){console.log('JSERR',r.result.exceptionDetails.text);return null;} return r.result&&r.result.result?r.result.result.value:null; }
(async()=>{
try{
  await wait(); let page=null;
  for(let i=0;i<30&&!page;i++){ try{ const l=await getJSON('/json/list'); page=l.find(t=>t.type==='page'); }catch(e){} if(!page) await sleep(300); }
  const c=await conn(page.webSocketDebuggerUrl);
  await c.send('Page.enable');
  await c.send('Page.navigate',{url:'http://127.0.0.1:8787/?t='+Date.now()});
  await sleep(2500);
  await ev(c, `SETTINGS.cols=6;SETTINGS.rows=2;saveSettings();build();setFocus(0,true);layout();`);
  await sleep(400);
  console.log(await ev(c, `JSON.stringify({
    rows:SETTINGS.rows,
    plateRows:[...document.querySelectorAll('#plate .row')].map(r=>({n:r.children.length,rect:r.getBoundingClientRect().height,top:r.getBoundingClientRect().top})),
    plateH:document.getElementById('plate').getBoundingClientRect().height,
    gridRows:[...document.querySelectorAll('#grid .row')].map(r=>({n:r.children.length,top:r.getBoundingClientRect().top})),
    plateCS:getComputedStyle(document.getElementById('plate')).height,
    names:[...document.querySelectorAll('#plate .tile')].map(t=>t.dataset.name).join(',')
  })`));
  await c.close();
}catch(e){ console.error('ERR',e.message); }
finally{ edge.kill(); await sleep(300); process.exit(0); }
})();
