const assert = require('node:assert/strict');
const C = require('../core.js'), scenes = require('../scenes.js');
global.TheaterColor = C;
global.TheaterAnalysis = require('../analysis.js');
const { TheaterAddon } = require('../addon.js');
const manifest = require('../manifest.json');
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
function near(a, b, e = 1e-6) { assert(Math.abs(a - b) < e, `${a} != ${b}`); }
function sample(name, id = '1', epoch = 'a') { return scenes.make(name, 48, 28, id, epoch); }
function solid(rgb) { const s = sample('black'); for (let i = 0; i < s.frame.pixels.length; i += 4) s.frame.pixels.set([...rgb,255], i); return s; }

test('linear RGB round trips through correct OKLab inverse', () => {
    for (const rgb of [[1,0,0], [0,0,1], [0,1,0], [.001,.003,.005], [.23,.52,.88]]) {
        C.fromLab(C.toLab(rgb)).forEach((v,i) => near(v,rgb[i]));
    }
});
test('transfer tags change decoding and unsupported HDR is rejected', () => {
    assert(C.decodeTransfer(.2,'srgb') > C.decodeTransfer(.2,'bt.1886'));
    near(C.decodeTransfer(.5,'gamma2.8'), .5 ** 2.8);
    const s = sample('day'); s.frame.color.transfer = 'pq';
    assert.throws(() => C.estimate(s.frame,s.mask), /Unsupported transfer/);
});
test('character colors do not contaminate a masked night sky', () => {
    const s = sample('night'), masked = C.estimate(s.frame,s.mask), whole = C.estimate(s.frame);
    assert(masked.linear[2] > masked.linear[0] * 4);
    assert(whole.linear[0] > masked.linear[0]);
    assert(C.luminance(masked.linear) < .03);
});
test('tiny bright pixels do not dominate a dark scene', () => {
    const s = solid([15,28,55]);
    for (let i = 0; i < 12; i++) s.frame.pixels.set([255,255,255,255],i*4);
    const result = C.estimate(s.frame);
    assert(C.luminance(result.linear) < .035);
    assert(result.linear[2] > result.linear[0]);
});

test('bright sky gains saturation past the old brightness limit without shifting hue',()=>{
    const s=solid([90,175,240]);
    const output=strength=>new C.Pipeline({saturation:strength,brightness:.25}).update(s.frame,null,0).linear;
    const normal=C.toLab(output(1.2)),richRgb=output(1.5),rich=C.toLab(richRgb);
    const relativeChroma=lab=>Math.hypot(lab[1],lab[2])/lab[0];
    assert(relativeChroma(rich)>relativeChroma(normal)*1.15);
    near(Math.atan2(rich[2],rich[1]),Math.atan2(normal[2],normal[1]),1e-5);
    assert(richRgb.every(v=>Number.isFinite(v)&&v>=0&&v<=.25));
});

test('outdoor and indoor lighting hues retain color beside neutral areas while scene luminance stays measured',()=>{
    for(const rgb of [[90,175,240],[105,165,75],[185,155,115],[115,155,185],[150,100,155]]) {
        const plain=solid(rgb),mixed=solid(rgb),neutral=C.decodeTransfer(230/255,'srgb');
        const count=Math.floor(mixed.frame.width*mixed.frame.height*.4);
        for(let i=0;i<count;i++)mixed.frame.pixels.set([230,230,230,255],i*4);
        const baseline=C.estimate(plain.frame),result=C.estimate(mixed.frame);
        const a=C.toLab(baseline.linear),b=C.toLab(result.linear);
        // Neutral areas still matter, but the dominant lighting tint survives.
        assert(Math.hypot(b[1],b[2])/b[0] > .75*Math.hypot(a[1],a[2])/a[0]);
        near(Math.atan2(a[2],a[1]),Math.atan2(b[2],b[1]),1e-5);
        const share=count/(mixed.frame.width*mixed.frame.height);
        near(result.luminance,baseline.luminance*(1-share)+neutral*share);
    }
});

test('richer color leaves gray neutral and small colored accents do not tint the whole scene',()=>{
    const s=solid([180,180,180]);
    const gray=C.estimate(s.frame,null,{saturation:2}).linear;
    gray.forEach(v=>near(v,C.decodeTransfer(180/255,'srgb')));
    for(let i=0;i<Math.floor(s.frame.width*s.frame.height*.02);i++)s.frame.pixels.set([0,100,255,255],i*4);
    const accented=C.toLab(C.estimate(s.frame,null,{saturation:2}).linear);
    assert(Math.hypot(accented[1],accented[2])<.005);
});
test('shadow lift preserves channel ratios when a saturated color reaches the output limit',()=>{
    const s=solid([255,145,0]);
    const normal=new C.Pipeline({brightness:1,response:1}).update(s.frame,null,0).linear;
    const lifted=new C.Pipeline({brightness:1,response:.6}).update(s.frame,null,0).linear;
    near(lifted[1]/lifted[0],normal[1]/normal[0]);assert(Math.max(...lifted)<=1);
});
test('letterbox removal keeps the same scene brightness', () => {
    const a = solid([40,100,160]), b = solid([40,100,160]);
    for (let y=0;y<4;y++) for(let x=0;x<48;x++) for(const yy of [y,27-y]) b.frame.pixels.set([0,0,0,255],(yy*48+x)*4);
    C.estimate(a.frame).linear.forEach((v,i) => near(v,C.estimate(b.frame).linear[i]));
});
test('a mask from another frame or epoch is rejected', () => {
    const s = sample('night'); s.mask.frameId='old'; assert.throws(()=>C.estimate(s.frame,s.mask),/does not match/);
    s.mask.frameId=s.frame.frameId; s.mask.epoch='old'; assert.throws(()=>C.estimate(s.frame,s.mask),/does not match/);
});
test('close-ups hold known background then lose chroma instead of copying skin', () => {
    const p = new C.Pipeline({brightness:1, closeupHold:.3}), s=sample('night');
    const first=p.update(s.frame,s.mask,0); let out;
    for(let i=1;i<=150;i++) { const a=sample('closeup',String(i+1)); out=p.update(a.frame,a.mask,i*.05); if(i===4) assert(out.linear[2]>out.linear[0]); }
    assert.equal(out.state,'fading to neutral');
    const lab=C.toLab(out.linear); assert(Math.hypot(lab[1],lab[2])<.01);
    assert(first.linear[2]>first.linear[0]);
});
test('persistent black fades to black instead of holding old light forever', () => {
    const p = new C.Pipeline({brightness:1}), s=sample('fire'); p.update(s.frame,s.mask,0); let out;
    for(let i=1;i<=80;i++) { const b=sample('black',String(i+1)); out=p.update(b.frame,b.mask,i*.05); }
    assert(Math.max(...out.linear)<1e-6);
});
test('minimum light level keeps black neutral and respects overall brightness and light gains', () => {
    const b=sample('black'), cfg={brightness:.25,minimumLightLevel:.02};
    const out=new C.Pipeline(cfg).update(b.frame,b.mask,0);
    out.linear.forEach(v=>near(v,.005));
    const dim=C.encode(out.linear,.5);
    dim.forEach(v=>{assert(v>0);near((v/65535)**2.2,.0025,1e-6);});
    const off=new C.Pipeline({...cfg,brightness:0}).update(b.frame,b.mask,0);
    off.linear.forEach(v=>near(v,0));
});
test('minimum light level lifts only dark scenes and keeps their color ordering', () => {
    const cfg={brightness:.25,minimumLightLevel:.02};
    const dark=solid([3,8,14]), lit=new C.Pipeline(cfg).update(dark.frame,null,0).linear;
    near(C.luminance(lit),.005);assert(lit[2]>lit[1]&&lit[1]>lit[0]);
    const bright=sample('day'), normal=new C.Pipeline({brightness:.25}).update(bright.frame,bright.mask,0);
    const floored=new C.Pipeline(cfg).update(bright.frame,bright.mask,0);
    floored.linear.forEach((v,i)=>near(v,normal.linear[i]));
});

test('the dark-scene floor preserves indoor lighting tints including subtle warm shadows',()=>{
    for(const rgb of [[18,14,10],[12,10,8],[3,8,14]]) {
        const s=solid(rgb),input=rgb.map(v=>C.decodeTransfer(v/255,'srgb'));
        const out=new C.Pipeline({brightness:.25,minimumLightLevel:.02}).update(s.frame,null,0).linear;
        near(C.luminance(out),.005);
        // Linear channel ratios establish that the floor brightened the light
        // color rather than adding white; the old neutral threshold also fails.
        for(let i=1;i<3;i++)near(out[i]/out[0],input[i]/input[0],1e-4);
    }
});

test('colored shadows fade smoothly to neutral black at the configured minimum',()=>{
    const p=new C.Pipeline({brightness:.25,minimumLightLevel:.02,flashGuard:false,settling:.35,cutTime:.15});
    const s=solid([3,8,14]),first=p.update(s.frame,null,0).linear;
    p.update(sample('black','2').frame,null,.1);
    const next=p.advance(.133).linear;
    assert(next[2]>next[0]);assert(C.toLab(next)[0]>0);
    assert(Math.hypot(...next.map((v,i)=>v-first[i]))>0);
    for(let i=1;i<=90;i++)p.advance(.133+i/30);
    p.lastResult.linear.forEach(v=>near(v,.005,1e-5));
});
test('black fades respect the configured transition time after the cut window', () => {
    const p=new C.Pipeline({brightness:1,settling:1.2,cutTime:.8,flashGuard:false});
    const white=solid([255,255,255]);p.update(white.frame,null,0);let previous,current;
    for(let i=1;i<=32;i++) { const b=sample('black',String(i+1));previous=current;current=p.update(b.frame,b.mask,i*.1); }
    near(Math.cbrt(C.luminance(current.linear)/C.luminance(previous.linear)),Math.exp(-.1/1.2));
});
test('single white flash is suppressed and an actual new scene is confirmed', () => {
    const p=new C.Pipeline({brightness:1}), a=sample('night'); const first=p.update(a.frame,a.mask,0);
    const f=sample('flash','2'), flash=p.update(f.frame,f.mask,.05);
    flash.linear.forEach((v,i)=>near(v,first.linear[i]));
    const b=sample('night','3'); p.update(b.frame,b.mask,.1);
    const c=sample('fire','4'); assert.equal(p.update(c.frame,c.mask,.15).cut,false);
    const d=sample('fire','5'); assert.equal(p.update(d.frame,d.mask,.2).cut,true);
});
test('seek epoch resets previous color and repeated samples do not advance time', () => {
    const p=new C.Pipeline({brightness:1}), a=sample('night');p.update(a.frame,a.mask,0);
    const b=sample('fire','1','new');const out=p.update(b.frame,b.mask,100);
    assert(out.linear[0]>out.linear[2]); assert.equal(p.update(b.frame,b.mask,200),out);
});
test('DDP encoding preserves per-light linear gain and packet boundaries', () => {
    const a=C.encode([.1,.3,.8],1),b=C.encode([.1,.3,.8],.5);
    near((b[2]/65535)**2.2, .5*(a[2]/65535)**2.2,3e-5);
    assert.equal(Buffer.from(C.packets([65535,0,0x1234],1,1)[0]).toString('hex'),'41010c01000000000006ffff00001234');
    const packets=C.packets([1,2,3],15,241); assert.equal(packets.length,2);
    assert.equal(packets[0][0],0x40);assert.equal(packets[1][0],0x41);
    assert.equal(new DataView(packets[1].buffer).getUint32(4),1440);
});
function host(changes={}) {
    const values=Object.fromEntries(Object.entries(manifest.settings).map(([k,v])=>[k,v.default]));Object.assign(values,{light1Address:'hyperk1.local',light2Address:'hyperl2.local'},changes);
    const calls=[], replies={}, active=new Map(), storage=new Map();let serial=0;
    const firmware=Object.fromEntries([1,2].map(i=>['http'+i,{state:{bri:255},info:{h16:true,live:true,leds:{count:64}}}]));
    const destinations=[1,2].flatMap(i=>[{id:'udp'+i,name:`hyperk${i}-ddp`,protocol:'udp',origin:`udp://${values['light'+i+'Address']}:4048`}, {id:'http'+i,name:`hyperk${i}-http`,protocol:'http',origin:`http://${values['light'+i+'Address']}:80`}]);
    const ajn={ settings:{get:()=>values},storage:{get:key=>storage.get(key)??null,set:(key,value)=>storage.set(key,value)},info:()=>({capabilities:{playerFrames:{major:1,minor:0}}}),
        timers:{set(){},clear(){}},playerFrames:{list:()=>[{playerId:'player'}],subscribe:()=>({subscriptionId:'sub'}),unsubscribe:()=>calls.push('unsubscribe'),read:()=>null},
        network:{selections:()=>({destinations}),request:(id,options)=>{const r='r'+(++serial);calls.push({id,options});active.set(r,{id,options});return {requestId:r};},
            result:id=>{const v=replies[id]||{state:'pending'};if(v.state!=='pending')active.delete(id);return v;},
            cancel:id=>{replies[id]={state:'failed',error:{message:'cancelled'}};},sendDatagram:(id,bytes)=>{calls.push({udp:id,bytes});return {bytesSent:bytes.length};}}};
    function complete(status=200, destination=null) { for(const [request,{id,options}] of active) {
        if(destination && id!==destination) continue;
        if(status===0) {replies[request]={state:'failed',error:{message:'Controller unreachable'}};continue;}
        if(status===200 && options.method==='POST') Object.assign(firmware[id].state,JSON.parse(options.body));
        replies[request]={state:'completed',status,body:new TextEncoder().encode(JSON.stringify(options.path==='/json'?firmware[id]:{success:true}))};
    } }
    return {ajn,calls,values,complete,destinations,firmware};
}

test('nearly tied background families blend without a winner-flip jump',()=>{
    function split(n) {
        const s=scenes.make('black',100,28,'1','a');
        for(let y=0;y<28;y++)for(let x=0;x<100;x++)s.frame.pixels.set(x<n?[200,45,30,255]:[30,70,200,255],(y*100+x)*4);
        return C.toLab(C.estimate(s.frame).linear);
    }
    const a=split(49),b=split(51);
    assert(Math.hypot(...a.map((v,i)=>v-b[i]))<.02);
});
test('output advances between analysis samples without changing the time constant',()=>{
    const p=new C.Pipeline({flashGuard:false,brightness:1,settling:.35,cutTime:.15});
    const a=sample('night'),b=sample('fire','2');p.update(a.frame,a.mask,0);p.update(b.frame,b.mask,.1);
    const start=p.state.slice(),target=p.target.slice();
    const one=p.advance(.133).linear,two=p.advance(.166).linear,three=p.advance(.2).linear;
    assert.notDeepEqual(one,two);assert.notDeepEqual(two,three);
    p.state.forEach((v,i)=>near(v,target[i]+(start[i]-target[i])*Math.exp(-.1/.15)));
});
test('one hostname selects both endpoints and a changed address needs Connect again',()=>{
    const h=host(),addon=new TheaterAddon(h.ajn);addon.destinations();
    assert.equal(addon.lights[1].http.origin,'http://hyperl2.local:80');
    assert.equal(addon.lights[1].udp.origin,'udp://hyperl2.local:4048');
    h.values.light1Address='another.local';addon.configure();
    assert.throws(()=>addon.destinations(),/Connect Light 1/);
});
test('whole-frame mode requests source frames before upscaling',()=>{
    const h=host({colorSource:'whole-frame'});let requested;
    h.ajn.playerFrames.subscribe=(player,options)=>{requested={player,...options};return {subscriptionId:'source'};};
    const addon=new TheaterAddon(h.ajn);addon.tick(50);
    assert.deepEqual(requested,{player:'player',stage:'source',width:96,height:54,maxFps:12});
});
test('30 Hz output continues a fade between sparse analysis samples',()=>{
    const h=host({sendToLights:true,colorSource:'whole-frame',flashGuard:false});let interval;
    h.ajn.timers.set=(_,ms)=>{interval=ms;};
    const addon=new TheaterAddon(h.ajn);assert.equal(interval,33);
    addon.acceptObservation(sample('night'));addon.send();h.complete();addon.tick(33);h.complete();addon.tick(66);
    addon.now=.1;addon.acceptObservation(sample('fire','2'));
    const before=h.calls.filter(c=>c.udp).length;
    addon.tick(133);addon.tick(166);addon.tick(199);
    const sends=h.calls.filter(c=>c.udp).slice(before);assert.equal(sends.length,6);
    assert.notDeepEqual(sends[0].bytes,sends[2].bytes);
});
test('default startup and firmware status action never power lights on',()=>{
    const h=host(),addon=new TheaterAddon(h.ajn);addon.tick(50);assert.equal(h.calls.length,0);
    addon.action('inspect');h.complete();addon.tick(100);assert(h.calls.every(x=>!x.options||x.options.path==='/json'));
    assert(addon.message.includes('native analysis'));
});
test('armed output checks firmware, powers once, then sends 16-bit colors',()=>{
    const h=host({sendToLights:true,colorSource:'whole-frame'}),addon=new TheaterAddon(h.ajn);
    addon.acceptObservation(sample('night'));addon.send(true);h.complete();addon.tick(50);
    h.complete();addon.tick(100);
    assert.equal(h.calls.filter(x=>x.options&&x.options.method==='POST').length,2);
    assert.equal(h.calls.filter(x=>x.udp).length,2);
    assert(h.calls.filter(x=>x.udp).every(x=>x.bytes[2]===0x0c));
    addon.tick(2200);assert.equal(h.calls.filter(x=>x.options&&x.options.method==='POST').length,2);
});
function streamingHost() {
    const h=host({sendToLights:true,colorSource:'whole-frame'}),addon=new TheaterAddon(h.ajn);
    addon.acceptObservation(sample('night'));addon.send();h.complete();addon.tick(50);h.complete();addon.tick(100);
    return {h,addon};
}
test('neutral test uses playback brightness and light balance without a hidden extra dimmer',()=>{
    const {h,addon}=streamingHost();addon.action('neutral');
    assert.deepEqual(addon.color,[.25,.25,.25]);
    addon.lights.forEach(l=>assert.deepEqual(l.lastValues,C.encode(addon.color,l.gain,addon.settings.gamma)));
});
test('calibration brightness reset recovers independently without restarting or changing saved calibration',()=>{
    const {h,addon}=streamingHost(),initial=C.encode(addon.color,addon.lights[0].gain,addon.settings.gamma);
    h.firmware.http1.state.bri=32;
    addon.tick(2200);h.complete();addon.tick(2233);
    const posts=h.calls.filter(x=>x.options&&x.options.method==='POST');
    assert.equal(posts.length,3);assert.equal(posts[2].id,'http1');
    assert.deepEqual(JSON.parse(posts[2].options.body),{bri:255});
    const sends=h.calls.filter(x=>x.udp).length;
    h.complete();addon.tick(2266);
    assert.equal(h.firmware.http1.state.bri,255);
    assert.equal(h.calls.filter(x=>x.udp).length,sends+1);
    assert.deepEqual(addon.lights[0].lastValues,initial);
    addon.tick(4300);h.complete();addon.tick(4333);
    assert.equal(h.calls.filter(x=>x.options&&x.options.method==='POST').length,3);
});
test('firmware calibration preview retains control until the live stream resumes',()=>{
    const {h,addon}=streamingHost();
    h.firmware.http1.state.bri=20;h.firmware.http1.info.live=false;
    addon.tick(2200);h.complete();addon.tick(2233);
    assert.equal(h.calls.filter(x=>x.options&&x.options.method==='POST').length,2);
    h.firmware.http1.info.live=true;
    addon.tick(4300);h.complete();addon.tick(4333);h.complete();addon.tick(4366);
    assert.equal(h.firmware.http1.state.bri,255);
});
test('a failed brightness check keeps streaming and Stop cancels monitoring',()=>{
    const {h,addon}=streamingHost();
    addon.tick(2200);h.complete(503);addon.tick(2233);
    assert(addon.lights.every(l=>l.ready));
    const sends=h.calls.filter(x=>x.udp).length;addon.tick(4300);
    assert.equal(h.calls.filter(x=>x.udp).length,sends+2);
    addon.tick(7300);addon.action('stop');const calls=h.calls.length;
    addon.tick(7400);addon.tick(10000);assert.equal(h.calls.length,calls);
});
test('stop releases observation, cancels requests, and ceases keepalive',()=>{
    const h=host({sendToLights:true,colorSource:'whole-frame'}),addon=new TheaterAddon(h.ajn);
    addon.tick(50);addon.acceptObservation(sample('fire'));addon.send(true);addon.action('stop');
    const sends=h.calls.filter(x=>x.udp).length;addon.tick(4000);
    assert.equal(h.calls.filter(x=>x.udp).length,sends);assert.equal(addon.color,null);assert(h.calls.includes('unsubscribe'));
});
test('missing mask cannot silently enter background mode',()=>{
    const h=host(),addon=new TheaterAddon(h.ajn);
    assert.throws(()=>addon.acceptObservation({frame:sample('night').frame}),/mask is required/);
});
test('native analysis decodes little-endian soft masks and rejects mismatched geometry',()=>{
    const s=sample('night'),f=s.frame;f.stage='source';f.mask=new Uint8Array(f.width*f.height*2);
    f.analysis={model:'skytnt.anime-seg.isnetis.v1',format:'unorm16le',foreground:1,width:f.width,height:f.height,stride:f.width*2};
    const view=new DataView(f.mask.buffer);for(let i=0;i<s.mask.values.length;i++)view.setUint16(i*2,s.mask.values[i]?65535:0,true);
    const o=TheaterAnalysis.observation(f);assert.deepEqual(o.mask.values,s.mask.values);
    const h=host();h.ajn.info=()=>({capabilities:{playerAnalysis:{major:1,minor:0}}});
    h.ajn.playerAnalysis={...h.ajn.playerFrames,status:()=>({state:'ready'}),read:()=>f};
    const addon=new TheaterAddon(h.ajn);addon.tick(80);assert.equal(addon.sample.source,'background');
    assert.equal(h.calls.length,0);addon.action('stop');assert(h.calls.includes('unsubscribe'));
    f.analysis.width--;assert.throws(()=>TheaterAnalysis.observation(f),/Invalid matched/);
});
test('a failed controller heartbeat stays offline until firmware and power are confirmed again',()=>{
    const {h,addon}=streamingHost();
    addon.now=3;addon.send();h.complete(0);addon.tick(3033);
    assert(addon.lights.every(l=>!l.ready && l.state==='Controller unreachable'));
    const before=h.calls.filter(c=>c.udp).length;
    addon.tick(4000);assert.equal(h.calls.filter(c=>c.udp).length,before);
    addon.tick(8100);h.complete();addon.tick(8133);h.complete();addon.tick(8166);
    assert(addon.lights.every(l=>l.ready && l.state==='streaming'));
});

test('a recovered light resumes with the healthy light after Stop and a fresh Follow timer',()=>{
    const {h,addon}=streamingHost();
    addon.tick(120000);h.complete(0,'http1');h.complete(200,'http2');addon.tick(120033);
    assert(!addon.lights[0].ready && addon.lights[1].ready);
    addon.tick(125100);h.complete();addon.tick(125133);h.complete();addon.tick(125166);
    assert(addon.lights.every(l=>l.ready && l.state==='streaming'));
    addon.action('stop');addon.action('follow');
    h.ajn.playerFrames.read=()=>sample('night','2').frame;
    // The host's elapsedMs restarts at zero whenever a timer is created.
    addon.tick(33);h.complete();addon.tick(66);h.complete();addon.tick(99);
    assert(addon.lights.every(l=>l.ready && l.state==='streaming'));
    const sent=h.calls.filter(c=>c.udp).length;
    addon.tick(2200);h.complete();addon.tick(2233);
    assert(h.calls.filter(c=>c.udp).length>=sent+2, 'both lights keep sending after recovery');
});
test('Stop persists across player activation and explicit Follow or Start resumes',()=>{
    const h=host();let timer=null;
    h.ajn.timers={set:(_,ms)=>timer=ms,clear:()=>timer=null};
    const first=new TheaterAddon(h.ajn);first.action('stop');assert.equal(timer,null);
    const next=new TheaterAddon(h.ajn);next.event({name:'start',data:{reason:'on_player'}});
    assert.equal(next.following,false);assert.equal(timer,null);
    next.action('follow');assert.equal(timer,33);
    next.event({name:'stop',data:{reason:'disabled'}});
    const third=new TheaterAddon(h.ajn);assert.equal(third.following,false);
    third.event({name:'start',data:{reason:'manual'}});assert.equal(third.following,true);
});
test('overloaded masks lower their requested rate without resetting colors or the saved limit',()=>{
    const h=host({frameRate:30}), rates=[];
    h.ajn.info=()=>({capabilities:{playerAnalysis:{major:1,minor:0}}});
    h.ajn.playerAnalysis={...h.ajn.playerFrames,
        subscribe:(_,request)=>{rates.push(request.maxFps);return {subscriptionId:'s'+rates.length};},status:()=>({state:'ready'})};
    const addon=new TheaterAddon(h.ajn);addon.tick(0);
    addon.color=[.1,.2,.3];const color=addon.color;
    for(let i=0;i<7;i++) {
        addon.now=i*.4;addon.adjustSampling({epoch:'1',frameId:String(i),producerDrops:i*3,analysis:{sampleAgeMs:60}});
    }
    assert.deepEqual(rates,[30,13]);assert.equal(addon.effectiveRate,13);
    assert.equal(h.values.frameRate,30);assert.equal(addon.color,color);
    assert(h.calls.includes('unsubscribe'));
});
let failed=0;
for(const [name,fn] of tests) { try{fn();console.log('PASS '+name);}catch(e){failed++;console.error('FAIL '+name+'\n'+e.stack);} }
console.log(`${tests.length-failed} passed, ${failed} failed`);process.exitCode=failed?1:0;
