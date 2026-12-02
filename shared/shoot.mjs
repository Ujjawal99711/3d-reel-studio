// usage: node shared/shoot.mjs <model> <outPrefix> [json list of shots]
// shot = {t, yaw, mode:'studio'|'moon'|'fire', action, pitch, dist, w, h}
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
import http from 'http'; import fs from 'fs'; import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const types = {'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.png':'image/png','.jpg':'image/jpeg','.json':'application/json'};
const srv = http.createServer((req,res)=>{ const p=path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  fs.readFile(p,(e,d)=>{ if(e){res.writeHead(404);res.end();return;} res.writeHead(200,{'Content-Type':types[path.extname(p)]||'application/octet-stream'}); res.end(d);});}).listen(0);
const port = srv.address().port;
const [,, model, out, shotsArg] = process.argv;
const shots = JSON.parse(shotsArg || '[{"t":0,"yaw":30},{"t":0,"yaw":150},{"t":0,"yaw":270,"mode":"moon"},{"t":1.2,"yaw":20,"mode":"fire"}]');
const w = shots[0].w||1080, h = shots[0].h||1350;
const browser = await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const page = await browser.newPage({viewport:{width:w,height:h}});
page.on('console', m=>{ if(m.type()==='error') console.log('[page]', m.text()); });
page.on('pageerror', e=>console.log('[pageerror]', e.message));
await page.goto(`http://localhost:${port}/shared/harness.html?model=${model}&w=${w}&h=${h}&ground=${shots[0].ground===0?0:1}`);
await page.waitForFunction('window.ready===true',{timeout:120000});
let i=0; for(const s of shots){ await page.evaluate(s=>window.render(s.t||0,s.yaw||0,s.mode,s.action,s.pitch??8,s.dist??1), s);
  const f=`${out}_${String(i++).padStart(3,'0')}.png`; await page.locator('canvas').screenshot({path:f}); console.log(f); }
await browser.close(); srv.close();
