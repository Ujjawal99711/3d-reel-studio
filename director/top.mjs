import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
import http from 'http'; import fs from 'fs'; import path from 'path';
const ROOT=path.resolve(path.dirname(new URL(import.meta.url).pathname),'..');
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript'};
const srv=http.createServer((req,res)=>{const p=path.join(ROOT,decodeURIComponent(req.url.split('?')[0]));fs.readFile(p,(e,d)=>{if(e){res.writeHead(404);res.end();return;}res.writeHead(200,{'Content-Type':types[path.extname(p)]||'application/octet-stream'});res.end(d);});}).listen(0);
const [,,outDir,times,w='1080',h='1920']=process.argv; fs.mkdirSync(outDir,{recursive:true});
const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const pg=await b.newPage({viewport:{width:+w,height:+h}}); pg.on('pageerror',e=>console.log('ERR',e.message)); pg.on('console',m=>{if(m.type()==='error')console.log('[c]',m.text())});
await pg.goto(`http://localhost:${srv.address().port}/director/director.html?w=${w}&h=${h}`); await pg.waitForFunction('window.ready===true',{timeout:300000});
console.log(await pg.evaluate(()=>window.topv())); await pg.locator('canvas').screenshot({path:outDir+'/top.png'}); await b.close(); srv.close(); process.exit(0);
let list; if(times.includes(':')){const [a,z,fps]=times.split(':').map(Number); list=[]; for(let f=a;f<z;f++) list.push([f,f/fps]);} else list=times.split(',').map((x,i)=>[i,+x]);
const t0=Date.now();
for(const [f,t] of list){ await pg.evaluate(t=>window.renderAt(t),t);
 const buf=await pg.locator('canvas').screenshot({type:'jpeg',quality:92}); fs.writeFileSync(`${outDir}/f${String(f).padStart(4,'0')}.jpg`,buf); }
console.log('done',list.length,'frames',((Date.now()-t0)/list.length/1000).toFixed(2),'s/frame'); await b.close(); srv.close();
