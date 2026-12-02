const { spawn } = require('child_process');
const http = require('http');
const WebSocket = require('ws');
const PORT = 9422;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const edge = spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', [
  '--headless=new','--remote-debugging-port='+PORT,'--user-data-dir='+process.env.TEMP+'\\edge-t'+Date.now(),
  '--window-size=1600,900','--no-first-run','--disable-gpu','--autoplay-policy=no-user-gesture-required','about:blank'], { stdio:'ignore' });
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
  await ev(c, `SETTINGS.saverSource='aerial'; saveSettings(); openSaver();`);
  for (let i=0;i<6;i++){
    await sleep(2500);
    console.log(i, await ev(c, `JSON.stringify({src:(document.getElementById('sVideo').currentSrc||'').slice(0,60), ready:document.getElementById('sVideo').readyState, t:+document.getElementById('sVideo').currentTime.toFixed(2), paused:document.getElementById('sVideo').paused, err:document.getElementById('sVideo').error?.code||0, photo:document.getElementById('sPhoto').classList.contains('show')})`));
  }
  await c.send('Page.captureScreenshot',{format:'png'}).then(r=>require('fs').writeFileSync('C:/Users/24368/Doubao/chats/2026-12-02/new-chat-1/am-web-tv/shot-saver-aerial.png',Buffer.from(r.result.data,'base64')));
  await c.close();
}catch(e){ console.error('ERR',e.message); }
finally{ edge.kill(); await sleep(300); process.exit(0); }
})();
