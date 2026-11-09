// Expose only the four workbench assets, on loopback. No uploads or device access.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const assets=new Map(['workbench.html','core.js','scenes.js','workbench.js'].map(name=>['/'+name,{
    body:readFileSync(join(root,name)),type:name.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8'
}]));
const server=createServer((req,res)=>{
    const asset=assets.get(req.url==='/'?'/workbench.html':req.url);
    if(!asset||!['GET','HEAD'].includes(req.method)){res.writeHead(404);res.end();return;}
    res.writeHead(200,{'Content-Type':asset.type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    res.end(req.method==='HEAD'?undefined:asset.body);
});
server.listen(0,'127.0.0.1',()=>console.log('Workbench: http://127.0.0.1:'+server.address().port+'/'));
