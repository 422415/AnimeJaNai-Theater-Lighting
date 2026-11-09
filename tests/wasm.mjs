// Run the actual color core in the AJN Wasm worker. Uses isolated data and no lights.
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const args=process.argv.slice(2), option=name=>{const i=args.indexOf(name);return i<0?null:args[i+1];};
const host=option('--host'),compiler=option('--compiler'),runtime=option('--runtime');
if(!host||!compiler||!runtime) throw new Error('Supply --host ajn-addon.exe --compiler javy.exe --runtime wasmtime.exe.');
const require=createRequire(import.meta.url),C=require('../core.js'),scenes=require('../scenes.js');
mkdirSync(join(root,'.work'),{recursive:true});
const work=mkdtempSync(join(root,'.work','wasm-')),source=join(work,'source');mkdirSync(source);
function cli(...parameters){
    const p=spawnSync(resolve(host),parameters,{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:4*1024*1024});
    if(p.error) throw p.error;
    if(p.status!==0) throw new Error(p.stderr+'\n'+p.stdout);
    return JSON.parse(p.stdout);
}
const manifest={schemaVersion:1,id:'org.animejanai.theater-color-probe',name:'Isolated color probe',version:'0.1.0',
    api:{major:1,minMinor:6},permissions:[],requiredCapabilities:{},activation:['manual']};
writeFileSync(join(source,'manifest.json'),JSON.stringify(manifest));
writeFileSync(join(source,'addon.js'),['core.js','scenes.js'].map(p=>readFileSync(join(root,p),'utf8')).join('\n')+`
function onEvent(event) {
    if(event.name!=="probe") return;
    const d=event.data,s=d.frame?{frame:d.frame,mask:{width:d.frame.width,height:d.frame.height,frameId:d.frame.frameId,epoch:d.frame.epoch,values:new Float32Array(d.frame.width*d.frame.height)}}:TheaterScenes.make(d.scene,d.width,d.height,d.id,"probe");
    const r=TheaterColor.estimate(s.frame,s.mask,d.options);
    const output=new TheaterColor.Pipeline(d.options).update(s.frame,s.mask,0).linear;
    return {linear:r.linear,output,coverage:r.coverage,packet:Array.from(TheaterColor.packets(TheaterColor.encode(output),1)[0])};
}`);
const pkg=join(work,'probe.ajnaddon'),data=join(work,'data');
cli('build',source,resolve(compiler),pkg);cli('install-dev',pkg,data);
const events=[160,96].flatMap(width=>['night','fire','day'].map((scene,id)=>({name:'probe',data:{scene,width,height:width*9/16,id:String(id)}})));
for(const [name,rgb,dark] of [['sky',[90,175,240]],['grass',[105,165,75]],['warm room',[185,155,115]],['cool room',[115,155,185]],['dim warm room',[12,10,8],true]]) {
    const {frame}=scenes.make('black',96,54,name,'probe');
    for(let i=0;i<frame.width*frame.height;i++)frame.pixels.set([...(!dark&&i%frame.width<38?[230,230,230]:rgb),255],i*4);
    frame.pixels=Array.from(frame.pixels);
    events.push({name:'probe',data:{scene:name,width:frame.width,frame,options:{saturation:1.5,minimumLightLevel:.02}}});
}
const gamma28 = scenes.make('day',96,54,'gamma28','probe').frame;
gamma28.color.transfer = 'gamma2.8'; gamma28.color.primaries = 'bt.601-625';
gamma28.pixels = Array.from(gamma28.pixels);
events.push({name:'probe',data:{scene:'BT.470BG',width:96,frame:gamma28}});
if(option('--frames')) for(const frame of JSON.parse(readFileSync(resolve(option('--frames')),'utf8')))events.push({name:'probe',data:{scene:frame.name,width:frame.width,frame}});
const replay=join(work,'events.json');writeFileSync(replay,JSON.stringify({schemaVersion:1,events}));
const results=cli('replay',manifest.id,data,resolve(runtime),replay);
for(let i=0;i<events.length;i++){
    const d=events[i].data,s=d.frame?{frame:d.frame,mask:{width:d.frame.width,height:d.frame.height,frameId:d.frame.frameId,epoch:d.frame.epoch,values:new Float32Array(d.frame.width*d.frame.height)}}:scenes.make(d.scene,d.width,d.height,d.id,'probe');
    const expected=C.estimate(s.frame,s.mask,d.options),actual=results[i].result;
    const output=new C.Pipeline(d.options).update(s.frame,s.mask,0).linear;
    actual.linear.forEach((v,k)=>assert(Math.abs(v-expected.linear[k])<1e-8));
    actual.output.forEach((v,k)=>assert(Math.abs(v-output[k])<1e-8));
    assert(Math.abs(actual.coverage-expected.coverage)<1e-8);
    assert.deepEqual(actual.packet,Array.from(C.packets(C.encode(output),1)[0]));
}
writeFileSync(join(work,'results.json'),JSON.stringify(results,null,2));
console.log(JSON.stringify({checks:events.length,parity:'passed',timings:results.map((r,i)=>({scene:events[i].data.scene,width:events[i].data.width,ms:Math.round(r.elapsedMilliseconds)})),results:join(work,'results.json')},null,2));
