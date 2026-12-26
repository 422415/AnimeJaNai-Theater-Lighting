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
test('real bars keep a stable exposure across seeks and a black frame, then release full picture',()=>{
    for(const [x,y] of [[12,0],[0,7]]) {
        const p=new C.Pipeline({brightness:1}),picture=scenes.make('black',96,54,'1','a').frame;
        const black=scenes.make('black',96,54,'3','b').frame;
        for(let j=y;j<54-y;j++)for(let i=x;i<96-x;i++)picture.pixels.set([160,160,160,255],4*(j*96+i));
        const expected=C.estimate(picture).luminance;
        near(p.update(picture,null,0).luminance,expected);
        picture.epoch='b';
        near(p.update(picture,null,2).luminance,expected);
        p.update(black,null,2.1);picture.frameId='4';
        near(p.update(picture,null,2.2).luminance,expected);
        for(let i=0;i<picture.pixels.length;i+=4)if(!picture.pixels[i])picture.pixels.set([255,255,255,255],i);
        picture.frameId='5';near(p.update(picture,null,2.3).luminance,C.estimate(picture).luminance);
    }
});
test('sparse edge pixels in a dark title do not change exposure or trigger a cut',()=>{
    const p=new C.Pipeline({brightness:1}), {frame}=scenes.make('black',96,54,'0','a');
    for(let y=12;y<42;y++)for(let x=23;x<73;x++)frame.pixels.set([255,255,255,255],4*(y*96+x));
    for(let i=0;i<16;i++){
        const v=i%2*255;frame.pixels.set([v,v,v,255,v,v,v,255]);frame.frameId=String(i);
        const out=p.update(frame,null,i/10);
        near(out.luminance,1500/(96*54),.002);assert(!out.cut);assert.equal(out.state,'following');
    }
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
test('seek preserves the displayed color, guards a flash and fades into the new scene',()=>{
    const p=new C.Pipeline({brightness:1}),a=sample('night'),first=p.update(a.frame,a.mask,0);
    const f=sample('flash','1','new'), out=p.update(f.frame,f.mask,100);
    out.linear.forEach((v,i)=>near(v,first.linear[i]));
    assert.equal(p.update(f.frame,f.mask,100.025),out);
    for(const [id,time] of [['2',100.05],['3',100.1]]) {
        const b=sample('fire',id,'new');p.update(b.frame,b.mask,time);
    }
    const next=p.advance(100.49);assert(next.linear[0]>next.linear[2]);
});
test('pausing on the only frame of a cut eventually displays the new color',()=>{
    const p=new C.Pipeline({brightness:1}),a=sample('night'),b=sample('fire','2');
    const first=p.update(a.frame,a.mask,0);p.update(b.frame,b.mask,.1);
    p.advance(.59).linear.forEach((v,i)=>near(v,first.linear[i]));
    const next=p.advance(.85);assert.equal(next.state,'following');assert(next.linear[0]>next.linear[2]);
});
test('DDP encoding preserves per-light linear gain and packet boundaries', () => {
    const a=C.encode([.1,.3,.8],1),b=C.encode([.1,.3,.8],.5);
    near((b[2]/65535)**2.2, .5*(a[2]/65535)**2.2,3e-5);
    assert.equal(Buffer.from(C.packets([65535,0,0x1234],1,1)[0]).toString('hex'),'41010c01000000000006ffff00001234');
    const packets=C.packets([1,2,3],15,241); assert.equal(packets.length,2);
    assert.equal(packets[0][0],0x40);assert.equal(packets[1][0],0x41);
    assert.equal(new DataView(packets[1].buffer).getUint32(4),1440);
});
function host(changes={}, legacy=false) {
    const values=Object.fromEntries(Object.entries(manifest.settings).map(([k,v])=>[k,v.default]));Object.assign(values,{light1Address:'hyperk1.local',light2Address:'hyperl2.local'},changes);
    const calls=[], replies={}, active=new Map(), storage=new Map();let serial=0;
    const firmware=Object.fromEntries([1,2].map(i=>['http'+i,{state:{bri:90},info:{h16:true,live:false,leds:{count:64},...legacy?{}:{addonBrightness:true,streamStop:true}}}]));
    let clock = 0;
    function standby(lamp) {
        lamp.info.live=false;
        lamp.state.bri=90;
    }
    function advance(now) {
        clock=now;
        for(const lamp of Object.values(firmware)) if(lamp?.info.live && clock-lamp.lastPacket>=6500) standby(lamp);
    }
    function stateCommand(lamp, command) {
        Object.assign(lamp.state,command);
        if(command.on===false || command.seg?.[0]?.col || (legacy && command.on===true)) lamp.info.live=false;
    }
    const destinations=[1,2].flatMap(i=>[{id:'udp'+i,name:`hyperk${i}-ddp`,protocol:'udp',addresses:['192.0.2.'+i],origin:`udp://${values['light'+i+'Address']}:4048`}, {id:'http'+i,name:`hyperk${i}-http`,protocol:'http',origin:`http://${values['light'+i+'Address']}:80`}]);
    const ajn={ settings:{get:()=>values},storage:{get:key=>storage.get(key)??null,set:(key,value)=>storage.set(key,value)},info:()=>({permissions:manifest.permissions,capabilities:{playerFrames:{major:1,minor:0}}}),
        timers:{set(){},clear(){}},playerFrames:{list:()=>[{playerId:'player'}],subscribe:()=>({subscriptionId:'sub'}),unsubscribe:()=>calls.push('unsubscribe'),read:()=>null},
        network:{selections:()=>({destinations}),request:(id,options)=>{const r='r'+(++serial);calls.push({id,options});active.set(r,{id,options});return {requestId:r};},
            result:id=>{const v=replies[id]||{state:'pending'};if(v.state!=='pending')active.delete(id);return v;},
            cancel:id=>{replies[id]={state:'failed',error:{message:'cancelled'}};},
            sendDatagram:(id,bytes)=>{
                const controller=firmware[id.replace('udp','http')];
                if(controller && !controller.calibrating) {
                    if(bytes.length===10 && Buffer.from(bytes).toString()==='HK-STOP-v1') standby(controller);
                    else if(bytes[0]&1) {
                        if (!controller.info.live && bytes[2]===12 && controller.info.addonBrightness && controller.state.bri)
                            controller.state.bri=255;
                        controller.info.live=true;
                        controller.lastPacket=clock;
                    }
                }
                calls.push({udp:id,bytes});return {bytesSent:bytes.length};
            }}};
    function complete(status=200, destination=null) { for(const [request,{id,options}] of active) {
        if(destination && id!==destination) continue;
        if(status===0) {replies[request]={state:'failed',error:{message:'Controller unreachable'}};continue;}
        if(status===200 && options.method==='POST') stateCommand(firmware[id],JSON.parse(options.body));
        replies[request]={state:'completed',status,body:new TextEncoder().encode(JSON.stringify(options.path==='/json'?firmware[id]:{success:true}))};
    } }
    return {ajn,calls,values,complete,destinations,firmware,advance,stateCommand};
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
    assert.equal(addon.destinations().length,1);assert.match(addon.lights[0].state,/Connect Light 1/);
});
test('whole-frame mode requests source frames before upscaling',()=>{
    const h=host({colorSource:'whole-frame'});let requested;
    h.ajn.playerFrames.subscribe=(player,options)=>{requested={player,...options};return {subscriptionId:'source'};};
    const addon=new TheaterAddon(h.ajn);addon.tick(50);
    assert.deepEqual(requested,{player:'player',stage:'source',width:96,height:54,maxFps:12});
});
test('output continues a fade between sparse analysis samples',()=>{
    const h=host({sendToLights:true,colorSource:'whole-frame',flashGuard:false});let interval;
    h.ajn.timers.set=(_,ms)=>{interval=ms;};
    const addon=new TheaterAddon(h.ajn);assert.equal(interval,28);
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
    assert.equal(addon.settings.colorSource,'whole-frame');assert.equal(addon.sourceApi,h.ajn.playerFrames);
    assert(!h.calls.some(c=>c.udp));
});
test('armed output starts the DDP timeout before raising the confirmed live brightness',()=>{
    const h=host({sendToLights:true,colorSource:'whole-frame'},true),addon=new TheaterAddon(h.ajn);
    addon.acceptObservation(sample('night'));addon.send(true);h.complete();addon.tick(50);
    assert.equal(h.calls.filter(x=>x.udp).length,2);
    assert(!h.calls.some(x=>x.options?.method==='POST'));
    addon.tick(350); h.complete(); addon.tick(400);
    const posts=h.calls.filter(x=>x.options?.method==='POST');
    assert.equal(posts.length,2);
    assert(posts.every(x=>x.options.body==='{"bri":255}'));
    const count=()=>h.calls.filter(x=>x.udp).length, before=count();
    addon.tick(430);h.complete();addon.tick(450);addon.tick(900);
    assert.equal(count(),before+6,'static pixels refresh during and just after the POST');
    addon.tick(960);assert.equal(count(),before+6,'normal keepalive resumes');
    assert(h.calls.filter(x=>x.udp).every(x=>x.bytes[2]===0x0c));
    addon.tick(2200);assert.equal(h.calls.filter(x=>x.options&&x.options.method==='POST').length,2);
});
function streamingHost(changes={}) {
    const h=host({sendToLights:true,colorSource:'whole-frame',...changes}),addon=new TheaterAddon(h.ajn);
    addon.acceptObservation(sample('night'));addon.send();h.complete();addon.tick(50);
    addon.tick(310);h.complete();addon.tick(350);h.complete();addon.tick(390);
    return {h,addon};
}
test('neutral test uses playback brightness and light balance without a hidden extra dimmer',()=>{
    const {h,addon}=streamingHost();addon.action('neutral');
    assert.deepEqual(addon.outputFor(addon.lights[0]),[.25,.25,.25]);
    addon.lights.forEach(l=>assert.deepEqual(l.lastValues,C.encode(addon.outputFor(l),l.gain,addon.settings.gamma)));
});
test('live overrides stay put for both brightness owners and zero is never raised',()=>{
    for(const owner of [true,false]){
        const h=host({sendToLights:true,colorSource:'whole-frame'}),addon=new TheaterAddon(h.ajn);
        const lamp=h.firmware.http1;
        lamp.info.addonBrightness=owner;
        h.firmware.http2.state.bri=0;
        addon.acceptObservation(sample('night'));addon.send();h.complete();addon.tick(50);
        assert.equal(lamp.state.bri,owner?255:90);
        h.stateCommand(lamp,{on:true,bri:32});assert(lamp.info.live);
        for(const t of [350,2500,4700,6800]){h.advance(t);addon.tick(t);h.complete();addon.tick(t+35);}
        assert.equal(lamp.state.bri,32);assert.equal(h.firmware.http2.state.bri,0);
        assert(!h.calls.some(c=>c.options?.method==='POST'));
        h.stateCommand(lamp,{on:false});assert(!lamp.info.live);
        addon.send(true);assert.equal(lamp.state.bri,owner?255:32);
        h.stateCommand(lamp,{seg:[{col:[[1,0,0]]}]});assert(!lamp.info.live);
        addon.send(true);h.advance(13300);assert(!lamp.info.live);assert.equal(lamp.state.bri,90);
    }
});
test('published alpha1 keeps its unreported controller choice on the first poll',()=>{
    const h=host({sendToLights:true,colorSource:'whole-frame'},true),addon=new TheaterAddon(h.ajn);
    for(const lamp of Object.values(h.firmware)) lamp.info.cn="Hyperk_0.0.5-quinled.4-alpha1";
    addon.acceptObservation(sample('night'));addon.send();h.complete();addon.tick(50);
    h.firmware.http2.state.bri=32;
    for(const t of [400,2600,4800]){h.advance(t);addon.tick(t);h.complete();addon.tick(t+35);}
    assert.equal(h.firmware.http1.state.bri,90);
    assert.equal(h.firmware.http2.state.bri,32);
    assert(!h.calls.some(c=>c.options?.method==="POST"));
});
test('legacy startup claims only once, leaves zero alone and re-arms after confirmed inactive',()=>{
    const h=host({sendToLights:true,colorSource:'whole-frame'},true),addon=new TheaterAddon(h.ajn);
    h.firmware.http2.state.bri=0;
    addon.acceptObservation(sample('night'));addon.send();h.complete();addon.tick(50);
    const check=t=>{addon.tick(t);h.complete();addon.tick(t+30);h.complete();addon.tick(t+60);};
    check(400);h.firmware.http1.state.bri=32;check(2600);check(4800);
    assert.equal(h.firmware.http1.state.bri,32);
    h.firmware.http1.calibrating=true;h.firmware.http1.info.live=false;check(7000);
    h.firmware.http1.calibrating=false;check(9200);
    assert.equal(h.firmware.http1.state.bri,255);assert.equal(h.firmware.http2.state.bri,0);
    assert.equal(h.calls.filter(c=>c.options?.method==='POST').length,2);
});
test('standby signal requires opt-in and capability, zero count is transient',()=>{
    const {h,addon}=streamingHost({signalStandby:true});
    h.firmware.http1.info.leds.count=0;h.firmware.http2.info.streamStop=false;
    addon.tick(2600);h.complete();addon.tick(2640);assert(addon.lights[0].ready);
    addon.action('stop');
    assert.equal(h.firmware.http1.info.live,false);assert(h.firmware.http2.info.live);
    assert.equal(h.calls.filter(c=>c.udp && c.bytes.length===10).length,1);
    const other=streamingHost();other.addon.action('stop');assert(other.h.firmware.http1.info.live);
});
test('disabling during a light test clears both streams without sending a standby packet',()=>{
    const {h,addon}=streamingHost({signalStandby:true});
    addon.action('neutral');
    assert(addon.lights.every(l=>l.testing && l.streamStop && l.lastSend!=null));
    const count=h.calls.filter(c=>c.udp).length;
    addon.event({name:'stop',data:{reason:'disabled'}});
    assert.equal(h.calls.filter(c=>c.udp).length,count);
    assert.equal(addon.test,null);
    assert(addon.lights.every(l=>!l.testing && l.lastSend==null));
});
test('firmware calibration preview retains control until the live stream resumes',()=>{
    const {h,addon}=streamingHost();
    h.firmware.http1.calibrating=true;
    h.firmware.http1.state.bri=20;h.firmware.http1.info.live=false;
    addon.tick(2600);h.complete();addon.tick(2633);
    assert.equal(h.calls.filter(x=>x.options&&x.options.method==='POST').length,0);
    assert.match(addon.lights[0].state,/inactive/);
    h.firmware.http1.calibrating=false;
    addon.tick(4700);h.complete();addon.tick(4733);h.complete();addon.tick(4766);
    assert.equal(h.firmware.http1.state.bri,255);
});
test('a failed brightness check keeps streaming and Stop cancels monitoring',()=>{
    const {h,addon}=streamingHost();
    addon.tick(2600);h.complete(503);addon.tick(2633);
    assert(addon.lights.every(l=>l.ready));
    const sends=h.calls.filter(x=>x.udp).length;addon.tick(4700);
    assert.equal(h.calls.filter(x=>x.udp).length,sends+2);
    addon.tick(7700);addon.action('stop');const calls=h.calls.length;
    addon.tick(7800);addon.tick(10400);assert.equal(h.calls.length,calls);
});
test('stop releases observation, cancels requests, and ceases keepalive',()=>{
    const h=host({sendToLights:true,colorSource:'whole-frame'}),addon=new TheaterAddon(h.ajn);
    addon.tick(50);addon.acceptObservation(sample('fire'));addon.send(true);addon.action('stop');
    const sends=h.calls.filter(x=>x.udp).length;addon.tick(4000);
    assert.equal(h.calls.filter(x=>x.udp).length,sends);assert.equal(addon.color,null);assert(h.calls.includes('unsubscribe'));
});
test('missing mask cannot silently enter background mode',()=>{
    const h=host({colorSource:'background'}),addon=new TheaterAddon(h.ajn);
    assert.throws(()=>addon.acceptObservation({frame:sample('night').frame}),/mask is required/);
});
test('native analysis decodes little-endian soft masks and rejects mismatched geometry',()=>{
    const s=sample('night'),f=s.frame;f.stage='source';f.mask=new Uint8Array(f.width*f.height*2);
    f.analysis={model:'skytnt.anime-seg.isnetis.v1',format:'unorm16le',foreground:1,width:f.width,height:f.height,stride:f.width*2};
    const view=new DataView(f.mask.buffer);for(let i=0;i<s.mask.values.length;i++)view.setUint16(i*2,s.mask.values[i]?65535:0,true);
    const o=TheaterAnalysis.observation(f);assert.deepEqual(o.mask.values,s.mask.values);
    const h=host({colorSource:'background'});h.ajn.info=()=>({permissions:manifest.permissions,capabilities:{playerAnalysis:{major:1,minor:0}}});
    h.ajn.playerAnalysis={...h.ajn.playerFrames,status:()=>({state:'ready'}),read:()=>f};
    const addon=new TheaterAddon(h.ajn);addon.tick(80);assert.equal(addon.sample.source,'background');
    assert.equal(h.calls.length,0);addon.action('stop');assert(h.calls.includes('unsubscribe'));
    f.analysis.width--;assert.throws(()=>TheaterAnalysis.observation(f),/Invalid matched/);
});
function analysisHost(){
    const h=host({colorSource:'background'});
    h.state='ready';h.starts=0;
    h.ajn.info=()=>({permissions:manifest.permissions,capabilities:{playerAnalysis:{major:1}}});
    h.ajn.playerAnalysis={...h.ajn.playerFrames,subscribe:()=>({subscriptionId:'sub'+(++h.starts)}),
        status:()=>({state:h.state,message:h.message}),read:()=>h.frame||null};
    return h;
}
test('background waits through sampler closure, then follows the replacement until player exit',()=>{
    const h=analysisHost();h.values.sendToLights=true;
    for(const light of Object.values(h.firmware))light.state.bri=255;
    const addon=new TheaterAddon(h.ajn);
    addon.tick(0);addon.acceptObservation(sample('night'));addon.send();h.complete();addon.tick(50);
    addon.tick(350);h.complete();addon.tick(400);h.complete();addon.tick(450);
    const checks=h.calls.filter(c=>c.options).length,sends=h.calls.filter(c=>c.udp).length;
    h.state='closed';addon.tick(1100);addon.tick(2150);
    assert(addon.color);assert.equal(h.starts,1);assert(h.calls.filter(c=>c.udp).length>sends);
    assert.equal(h.calls.filter(c=>c.options).length,checks);
    h.state='ready';const frame=h.frame=sample('fire','1','b').frame;
    frame.stage='source';frame.mask=new Uint8Array(frame.width*frame.height*2);
    frame.analysis={format:'unorm16le',foreground:1,width:frame.width,height:frame.height,stride:frame.width*2};
    addon.tick(3500);assert.equal(addon.sample.epoch,'b');assert(addon.lights.every(l=>l.ready));
    h.ajn.playerAnalysis.list=()=>[];addon.tick(4600);assert(!addon.color);assert(!addon.subscription);
});
test('a closed background stream releases the lights after 15 seconds even with unlimited pause',()=>{
    const h=analysisHost();h.values.idleTimeout=0;h.values.sendToLights=true;
    const addon=new TheaterAddon(h.ajn);addon.tick(0);addon.acceptObservation(sample('night'));
    addon.send();h.complete();addon.tick(50);
    h.state='closed';addon.tick(1000);addon.tick(15999);assert(addon.color);
    addon.tick(16000);assert(!addon.color);assert(addon.lights.every(l=>!l.lastValues));
    addon.tick(18000);assert.match(addon.message,/Video ended/);assert.equal(h.starts,1);
    h.state='ready';const f=h.frame=sample('fire','1','b').frame;
    f.stage='source';f.mask=new Uint8Array(f.width*f.height*2);
    f.analysis={format:'unorm16le',foreground:1,width:f.width,height:f.height,stride:f.width*2};
    addon.tick(19000);assert.equal(addon.sample.epoch,'b');
});
test('three failed reads suspend only the selected player and a restart resumes automatically',()=>{
    const h=host({playerNumber:2}),starts=[];
    let players=[{playerId:'other'},{playerId:'old'}],interval;
    h.ajn.timers.set=(_,ms)=>{interval=ms;};
    h.ajn.timers.clear=()=>{interval=null;};
    h.ajn.playerFrames.list=()=>players;
    h.ajn.playerFrames.subscribe=id=>{starts.push(id);return {subscriptionId:id};};
    h.ajn.playerFrames.read=id=>{
        if(id==='old')throw Object.assign(new Error('No frames'),{code:'frame_unavailable'});
        return sample('day').frame;
    };
    const addon=new TheaterAddon(h.ajn);
    addon.tick(0);addon.tick(3000);addon.tick(9000);
    assert.equal(interval,2000);assert(!addon.subscription);
    // Replacing the timer resets host elapsedMs. Changes to another slot do not count.
    players[0]={playerId:'unrelated'};addon.tick(2000);
    players.pop();addon.tick(4000);
    assert.deepEqual(starts,['old','old','old']);assert.equal(interval,2000);
    players.push({playerId:'new'});addon.tick(6000);
    assert.deepEqual(starts,['old','old','old','new']);assert(addon.color);assert.equal(interval,28);
    addon.action('stop');assert.equal(interval,null);
});
test('repeated setup failures stop model requests on the same player until Follow and include host detail',()=>{
    const h=analysisHost(),addon=new TheaterAddon(h.ajn);
    h.state='idle';addon.tick(0);addon.tick(3000);h.message='Model transfer timed out';
    addon.tick(9000);addon.tick(120000);assert.equal(h.starts,3);assert(!addon.subscription);
    assert.match(addon.message,/Model transfer timed out.*Follow playback/);
    h.state='ready';addon.action('follow');addon.tick(3100);assert.equal(h.starts,4);
});
test('analysis setup explains progress, waits between retries and resets after a sample',()=>{
    const h=analysisHost(),addon=new TheaterAddon(h.ajn);
    h.state='provisioningModel';addon.tick(0);assert.match(addon.message,/Downloading/);
    h.state='loading';addon.tick(1000);assert.match(addon.message,/Loading/);
    h.state='unsupportedFormat';addon.tick(2000);assert.match(addon.message,/whole-frame.*DirectML/);
    h.state='failed';addon.tick(3000);assert.match(addon.message,/whole-frame.*DirectML/);
    assert.deepEqual(h.calls,['unsubscribe']);addon.action('follow');addon.tick(5999);assert.equal(h.starts,1);
    h.state='modelMissing';addon.tick(6000);assert.equal(h.starts,2);
    h.state='ready';addon.tick(11999);assert.equal(h.starts,2);addon.tick(12000);assert.equal(h.starts,3);
    addon.acceptObservation(sample('night'));h.state='idle';addon.tick(13000);
    assert.match(addon.message,/did not start.*3 seconds/);assert.equal(addon.subscription,null);
});
test('changing the rate leaves paused output intact until the optional idle timeout',()=>{
    const {h,addon}=streamingHost(),order=[],previous=addon.sample;
    h.ajn.playerFrames.subscribe=(_,req)=>{order.push(req.maxFps);return {subscriptionId:'new'};};
    h.ajn.playerFrames.unsubscribe=id=>order.push(id);
    h.values.frameRate=30;h.values.idleTimeout=3;addon.configure();
    const count=()=>h.calls.filter(c=>c.udp).length,before=count();
    addon.tick(2500);assert.deepEqual(order,[40,'sub']);assert.equal(addon.sample.color,previous.color);
    assert(count()>before);assert.equal(addon.timerInterval,28);
    h.ajn.playerFrames.read=()=>sample('night').frame;
    addon.tick(3000);assert(!addon.color);const stopped=count();
    addon.tick(12000);assert.equal(count(),stopped);assert.match(addon.message,/Idle hold expired/);
    h.ajn.playerFrames.read=()=>sample('fire','2').frame;
    addon.tick(12050);h.complete();addon.tick(12100);assert(count()>stopped);assert.equal(addon.sample.frameId,'2');
});
test('paused color expires at the new default and short positive holds last two seconds',()=>{
    const {addon}=streamingHost();addon.tick(59999);assert(addon.color);addon.tick(60000);assert(!addon.color);
    const short=streamingHost({idleTimeout:.25}).addon;
    short.tick(1999);assert(short.color);short.tick(2000);assert(!short.color);
});
test('high whole-frame rates use fast output ticks without exceeding the analysis budget',()=>{
    const h=host({frameRate:23});let reads=0;
    h.ajn.playerFrames.read=()=>{reads++;return null;};
    const addon=new TheaterAddon(h.ajn);
    for(let ms=0;ms<2000;ms+=31)addon.tick(ms);
    assert.equal(reads,46);assert.equal(addon.effectiveRate,23);
});
test('a changed device approval resumes active following but never overrides explicit Stop',()=>{
    const h=host(),addon=new TheaterAddon(h.ajn);
    addon.event({name:'stop',data:{reason:'disabled'}});h.destinations[0].id='changed';
    const resumed=new TheaterAddon(h.ajn);assert(resumed.following);
    resumed.action('stop');resumed.event({name:'stop',data:{reason:'disabled'}});
    h.destinations.pop();assert(!new TheaterAddon(h.ajn).following);
});
test('unexpected player and network errors report the failure and retry without stopping',()=>{
    const {h,addon}=streamingHost(),result=h.ajn.network.result;
    let reads=0;
    h.ajn.playerFrames.read=()=>{if(++reads===1)throw new Error('busy player');return sample('fire','2').frame;};
    addon.tick(3000);assert.equal(addon.message,'busy player');
    h.complete();h.ajn.network.result=id=>{h.ajn.network.result=result;result(id);throw new Error('busy network');};
    addon.tick(3050);assert.match(addon.lights[0].state,/busy network/);assert(addon.lights[1].ready);
    addon.tick(3999);assert.equal(reads,1);addon.tick(4100);assert.equal(addon.sample.frameId,'2');
    h.complete();addon.tick(4150);assert.equal(addon.lights[0].state,'streaming');
});
test('two dropped checks keep streaming, three require a fresh firmware check',()=>{
    const {h,addon}=streamingHost(),sent=()=>h.calls.filter(c=>c.udp==='udp1').length;
    const before=sent();
    for(const t of [3000,4100,5200]){
        addon.tick(t);h.complete(0,'http1');h.complete(200,'http2');addon.tick(t+33);
        assert(addon.lights[1].ready);
        if(t<5200)assert(addon.lights[0].ready && addon.lights[0].state.includes('unconfirmed'));
    }
    assert(sent()>before);assert(!addon.lights[0].ready);
    const stopped=sent();addon.tick(8000);assert.equal(sent(),stopped);
    addon.tick(10300);h.complete();addon.tick(10333);
    assert(addon.lights.every(l=>l.ready && l.lastValues));assert(sent()>stopped);
});
test('a good heartbeat clears the failure streak and Stop resets both light timers',()=>{
    const {h,addon}=streamingHost({idleTimeout:0});
    addon.tick(120000);h.complete(0,'http1');h.complete(200,'http2');addon.tick(120033);
    assert.equal(addon.lights[0].checkFailures,1);
    addon.tick(121100);h.complete();addon.tick(121133);
    assert(addon.lights.every(l=>l.ready && !l.checkFailures));
    addon.action('stop');addon.action('follow');
    h.ajn.playerFrames.read=()=>sample('night','2').frame;
    // The host's elapsedMs restarts at zero whenever a timer is created.
    addon.tick(33);h.complete();addon.tick(66);h.complete();addon.tick(99);
    assert(addon.lights.every(l=>l.ready && l.lastValues));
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
    next.action('follow');assert.equal(timer,28);
    next.event({name:'stop',data:{reason:'disabled'}});
    const third=new TheaterAddon(h.ajn);assert.equal(third.following,false);
    third.event({name:'start',data:{reason:'manual'}});assert.equal(third.following,true);
});
test('overloaded masks lower their requested rate without resetting colors or the saved limit',()=>{
    const h=host({frameRate:30,colorSource:'background'}), rates=[];
    h.ajn.info=()=>({permissions:manifest.permissions,capabilities:{playerAnalysis:{major:1,minor:0}}});
    h.ajn.playerAnalysis={...h.ajn.playerFrames,
        subscribe:(_,request)=>{rates.push(request.maxFps);return {subscriptionId:'s'+rates.length};},status:()=>({state:'ready'})};
    const addon=new TheaterAddon(h.ajn);addon.tick(0);assert.equal(addon.timerInterval,34);
    addon.color=[.1,.2,.3];const color=addon.color;
    for(let i=0;i<7;i++) {
        addon.now=i*.4;addon.adjustSampling({epoch:'1',frameId:String(i),producerDrops:i*3,analysis:{sampleAgeMs:60}});
    }
    assert.deepEqual(rates,[30,13]);assert.equal(addon.effectiveRate,13);
    assert.equal(h.values.frameRate,30);assert.equal(addon.color,color);
    assert(h.calls.includes('unsubscribe'));
    for(let i=0;i<17;i++){
        addon.now=3+i*.4;addon.adjustSampling({epoch:'2',frameId:String(i),producerDrops:0,analysis:{sampleAgeMs:1}});
    }
    assert(addon.effectiveRate>13 && addon.effectiveRate<=30);
    addon.action('stop');addon.action('follow');assert.equal(addon.effectiveRate,30);
});
test('one LSB across a palette bin cannot create false cuts',()=>{
    const p=new C.Pipeline({saturation:1.5}), colors=new Set();
    const {frame}=scenes.make('black',96,54,'0','a');
    frame.color.transfer='bt.1886';
    for(let i=0;i<5184;i++) frame.pixels.set([...(i<1581?[219,79,43]:i<4095?[55,214,113]:[197,84,171]),255],i*4);
    for(let n=0;n<12;n++){
        frame.frameId=String(n);
        frame.pixels[4*1580+1]=79+((n>>2)&1);
        const out=p.update(frame,null,n/12);
        assert(!out.cut); colors.add(C.hex(out.linear));
    }
    assert.equal(colors.size,1);
});
test('a moving new scene clears flash suppression within three samples',()=>{
    const p=new C.Pipeline(), a=sample('night');
    p.update(a.frame,a.mask,0);
    for(let i=1;i<=3;i++){
        const s=solid(Array(3).fill(i%2?160:200));
        s.frame.frameId='new'+i;
        const out=p.update(s.frame,null,i/12);
        if(i===3) assert(out.cut);
    }
    assert(C.luminance(p.advance(.5).linear)>.03);
});
test('a flash over a neutralized close-up cannot renew the old hue',()=>{
    const p=new C.Pipeline({closeupHold:.3}), a=sample('night');
    p.update(a.frame,a.mask,0);
    for(let i=1;i<=64;i++){
        const s=sample('closeup',String(i+1));
        p.update(s.frame,s.mask,i/10);
    }
    const before=p.lastResult.linear, flash=sample('flash','flash');
    p.update(flash.frame,flash.mask,6.5);
    const close=sample('closeup','return'), out=p.update(close.frame,close.mask,6.6);
    assert.equal(out.state,'fading to neutral');
    out.linear.forEach((c,i)=>near(c,before[i],1e-4));
});
test('a one-step BT.1886 shadow change keeps its hue near the floor',()=>{
    const result=[10,11].map(r=>{
        const s=solid([r,7,4]);s.frame.color.transfer='bt.1886';
        return new C.Pipeline({minimumLightLevel:.02,saturation:1.5}).update(s.frame,null,0).linear;
    });
    assert(result[0][0]>result[0][2]);
    assert(Math.hypot(...C.toLab(result[0]).map((x,i)=>x-C.toLab(result[1])[i]))<.02);
});
test('one broken UDP destination does not stop the other light',()=>{
    const {h,addon}=streamingHost(),send=h.ajn.network.sendDatagram;
    h.ajn.network.sendDatagram=(id,bytes)=>{
        if(id==='udp1') throw Object.assign(new Error('offline'),{code:'network_unavailable'});
        send(id,bytes);
    };
    const before=h.calls.length;
    addon.send(true);
    assert.equal(addon.lights[0].state,'offline');
    assert.deepEqual(h.calls.slice(before).filter(c=>c.udp).map(c=>c.udp),['udp2']);
});
test('address aliases cannot send competing gains to one controller',()=>{
    const h=host({sendToLights:true,colorSource:'whole-frame'}),addon=new TheaterAddon(h.ajn);
    h.destinations[2].addresses=h.destinations[0].addresses;
    addon.acceptObservation(sample('night'));addon.send();h.complete();addon.tick(50);
    assert.deepEqual(h.calls.filter(c=>c.udp).map(c=>c.udp),['udp1']);
    assert.match(addon.lights[1].state,/same controller/);
});
test('a monitor rechecks count and 16-bit support before the next send',()=>{
    const {h,addon}=streamingHost();
    h.firmware.http1.info.leds.count=240;
    h.firmware.http2.info.h16=false;
    addon.tick(2500);h.complete();addon.tick(2550);
    const count=h.calls.length;addon.send(true);
    const next=h.calls.slice(count).filter(c=>c.udp);
    assert.deepEqual(next.map(c=>[c.udp,c.bytes.length]),[['udp1',1450]]);
    assert.equal(addon.lights[1].ready,false);
    h.firmware.http1=null;addon.action('inspect');h.complete();addon.tick(2600);
    assert.equal(addon.lights[0].ready,false);
});
test('a stopped manual recheck bypasses the paused automatic retry clock',()=>{
    const h=host(),addon=new TheaterAddon(h.ajn);
    addon.action('stop');addon.action('inspect');h.complete(503);addon.tick(50);
    const n=h.calls.length;
    addon.action('inspect');assert.equal(h.calls.length,n+2);
    h.complete();addon.tick(33);assert(addon.lights.every(l=>l.ready));
    assert.match(addon.status().message,/firmware checked/);
    assert(!addon.timerRunning);
});
test('output tuning while paused reuses the frame, session and subscription',()=>{
    const {h,addon}=streamingHost(), id=addon.sample.frameId, session=addon.lights[0], n=h.calls.length;
    h.values.brightness=.46;h.values.saturation=1.2;
    const status=addon.event({name:'settings.changed'});
    addon.tick(420);
    assert.equal(status.sample.frameId,id);assert.equal(session,addon.lights[0]);
    assert.notEqual(status.sample.color,'#000000');
    assert.deepEqual(h.calls.slice(n).map(c=>c.udp),['udp1','udp2']);
});
test('a paused test restores the scene on timeout or Follow',()=>{
    const {h,addon}=streamingHost(), before=addon.lights[0].lastValues;
    addon.action('warm');assert.notDeepEqual(addon.lights[0].lastValues,before);
    addon.tick(5400);
    assert.deepEqual(addon.lights[0].lastValues,before);
    addon.action('cool');addon.action('follow');
    assert.deepEqual(addon.lights[0].lastValues,before);
    assert.equal(addon.test,null);
});
test('test duration starts on first DDP and Stop prevents late requests from turning lights on',()=>{
    const h=host({sendToLights:true}), addon=new TheaterAddon(h.ajn);
    addon.action('stop');addon.action('neutral');
    addon.tick(5100);assert.equal(h.calls.filter(c=>c.udp).length,0);
    h.complete();addon.tick(5400);
    assert.equal(h.calls.filter(c=>c.udp).length,2);
    addon.tick(10000);assert(addon.test);
    addon.action('stop');h.complete();addon.tick(10500);
    assert.equal(addon.test,null);assert(!h.calls.some(c=>c.options?.method==='POST'));
});
test('persistent format errors reuse the subscription and recover when the input changes',()=>{
    const h=host({colorSource:'whole-frame'}), addon=new TheaterAddon(h.ajn);
    h.ajn.playerFrames.read=()=>{throw Object.assign(new Error('unsupported'),{code:'frame_format_unavailable'});};
    for(let i=0;i<5;i++)addon.tick(1100*i);
    assert(!h.calls.includes('unsubscribe'));assert.equal(addon.sample,null);
    h.ajn.playerFrames.read=()=>sample('day').frame;
    addon.tick(5600);assert.equal(addon.sample.source,'whole frame');
});
let failed=0;
for(const [name,fn] of tests) { try{fn();console.log('PASS '+name);}catch(e){failed++;console.error('FAIL '+name+'\n'+e.stack);} }
console.log(`${tests.length-failed} passed, ${failed} failed`);process.exitCode=failed?1:0;
