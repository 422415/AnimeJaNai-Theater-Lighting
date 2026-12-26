/* Local-only visual harness. No fetch, sockets, device calls or remote assets. */
(() => {
    'use strict';
    const $ = id => document.getElementById(id), C = TheaterColor;
    const config = {...C.defaults, gain1:.5, gain2:1};
    const controlDefs = [
        ['brightness','Playback brightness',0,1,.01,'Everyday level for both lights. 0.25 = 25%; scene brightness still follows the video.'],
        ['minimumLightLevel','Dark-scene minimum',0,1,.01,'Lifts dim scenes while keeping their hue; true black fades to neutral. Try 0.02 (2% of Playback brightness).'],
        ['saturation','Color strength',0,2,.05,'Try 1.2–1.5 for richer color. At the output limit, vivid colors can get darker instead of paler.'],
        ['response','Shadow response',.6,1.5,.05,'Normally leave at 1. Below 1 lifts darker scenes; above 1 darkens them.'],
        ['settling','Transition time',.05,3,.05,'Seconds to follow ordinary color changes.'],
        ['gain1','Light 1 balance',0,1,.01],['gain2','Light 2 balance',0,1,.01],
        ['cutTime','Confirmed cut transition',.05,1,.05],
        ['closeupHold','Close-up hold',0,5,.1],
        ['minCoverage','Minimum background fraction',.01,.5,.01]
    ];
    let pipeline = new C.Pipeline(config), current='night', serial=0, output=null, imported=null;
    let sequenceRunning=false, sequenceTime=null, lastTick=performance.now()/1000;
    let importId=0, maskId=0;
    const history=[], names={night:'Night sky',fire:'Firelight',day:'Daylight',closeup:'Close-up',black:'Black',flash:'Flash'};
    const sequence=[['night',3],['flash',1/12],['night',1.5],['closeup',6],['fire',3],['day',3],['black',3]];
    function error(message){$('error').textContent=message;}
    for(const [key,label,min,max,step,hint] of controlDefs){
        const block=document.createElement('div');block.className='slider';
        const labelNode=document.createElement('label');labelNode.htmlFor=key;labelNode.append(label);
        const value=document.createElement('output');value.id=key+'-value';value.htmlFor=key;labelNode.append(value);
        const input=document.createElement('input');Object.assign(input,{id:key,type:'range',min,max,step,value:config[key]});
        block.append(labelNode,input);
        if(hint){const note=document.createElement('div');note.className='hint';note.textContent=hint;block.append(note);}
        $(key.startsWith('gain')?'gains':['response','cutTime','closeupHold','minCoverage'].includes(key)?'advanced':'controls').append(block);
        input.addEventListener('input',()=>{config[key]=Number(input.value);applySettings();});
    }
    function applySettings(){
        pipeline.options={...pipeline.options,...config};
        for(const [key] of controlDefs){$(key).value=config[key];$(key+'-value').textContent=config[key].toFixed(2);}
        $('flashGuard').checked=config.flashGuard;
        for(const i of [1,2])$('gain-label'+i).textContent=config['gain'+i].toFixed(2);
    }
    $('flashGuard').addEventListener('change',()=>{config.flashGuard=$('flashGuard').checked;applySettings();});
    $('reset').addEventListener('click',()=>{Object.assign(config,C.defaults,{gain1:.5,gain2:1});pipeline=new C.Pipeline(config);applySettings();});
    for(const [key,label] of Object.entries(names)){
        const button=document.createElement('button');button.textContent=label;button.dataset.scene=key;
        button.addEventListener('click',()=>{
            importId++; sequenceTime=null; sequenceRunning=false;
            current=key;imported=null;$('mask-file').disabled=true;selectScene();error('');
        });
        $('presets').append(button);
    }
    function selectScene(){
        $('scene-name').textContent=imported?imported.name:names[current];
        $('source-note').textContent=imported?(imported.mask?'Local image + supplied mask':'Local image · whole frame'):'Synthetic scene + known mask';
        $('exclude').disabled=!!imported&&!imported.mask;
        $('overlay').disabled=!!imported&&!imported.mask;
        if(!imported)$('upload-note').textContent='Files stay in this browser. A mask is optional: white excludes foreground, black keeps background.';
        $('sequence').textContent=sequenceRunning?'Pause sequence':sequenceTime===null?'Play sequence':'Resume sequence';
        for(const button of $('presets').children){button.classList.toggle('active',!imported&&button.dataset.scene===current);button.setAttribute('aria-pressed',String(!imported&&button.dataset.scene===current));}
    }
    $('sequence').addEventListener('click',()=>{
        importId++;
        if(sequenceTime===null){sequenceTime=0;imported=null;current='night';$('mask-file').disabled=true;pipeline.reset();}
        lastTick=performance.now()/1000;
        sequenceRunning=!sequenceRunning;selectScene();
    });
    function observation(){
        if(!imported)return TheaterScenes.make(current,96,54,String(++serial),'demo');
        const frame={...imported.frame,frameId:String(++serial),epoch:'image'};
        return {frame,mask:imported.mask?{...imported.mask,frameId:frame.frameId,epoch:frame.epoch}:null};
    }
    function drawScene(s){
        const canvas=$('scene');canvas.width=s.frame.width;canvas.height=s.frame.height;
        const bytes=new Uint8ClampedArray(s.frame.pixels);
        if($('overlay').checked&&s.mask)for(let i=0;i<s.mask.values.length;i++){
            const a=s.mask.values[i]*.65;
            bytes[4*i]=bytes[4*i]*(1-a)+230*a;bytes[4*i+1]*=(1-a);bytes[4*i+2]=bytes[4*i+2]*(1-a)+180*a;
        }
        canvas.getContext('2d').putImageData(new ImageData(bytes,canvas.width,canvas.height),0,0);
        $('mask-caption').textContent=$('exclude').checked&&s.mask?($('overlay').checked?'MAGENTA = EXCLUDED FOREGROUND':'CHARACTERS EXCLUDED'):'WHOLE FRAME · CHARACTERS INCLUDED';
    }
    function drawResult(r,now){
        $('coverage').textContent=Math.round(r.coverage*100)+'%';
        $('luma').textContent=(r.luminance*100).toFixed(1)+'%';
        $('state').textContent=({'following':'Following','checking scene change':'Checking cut','holding background':'Holding','fading to neutral':'Neutral fade'})[r.state]||r.state;
        $('palette').replaceChildren();
        for(const p of r.palette){const el=document.createElement('span');el.className='swatch';el.style.flex=String(p.share);el.style.background=C.hex(C.gamut(p.lab));el.title=Math.round(p.share*100)+'% of usable background';$('palette').append(el);}
        const black=config.minimumLightLevel*config.brightness>0?'Black fades to the neutral minimum.':'Black fades to darkness.';
        $('palette-note').textContent=r.palette.length?'Color families weighted by screen area.':r.black?black:'Holding the last background before fading to neutral.';
        for(const i of [1,2]){const hex=C.hex(r.linear,config['gain'+i]);$('hex'+i).textContent=hex.toUpperCase();$('chip'+i).style.background=hex;document.documentElement.style.setProperty('--lamp'+i,hex);}
        if(!history.length || now-history.at(-1).time>=.08) history.push({time:now,color:C.hex(r.linear)});
        while(history.length>1 && history[1].time<=now-20)history.shift();
        const canvas=$('history'),ctx=canvas.getContext('2d');ctx.clearRect(0,0,canvas.width,canvas.height);
        const x=t=>(1-(now-t)/20)*canvas.width;
        history.forEach(({time,color},i)=>{
            ctx.fillStyle=color;
            ctx.fillRect(x(time),0,x(history[i+1]?.time??now)-x(time)+1,canvas.height);
        });
    }
    let nextAnalysis = 0;
    function tick(){
        const now=performance.now()/1000,dt=Math.min(.25,now-lastTick);lastTick=now;
        const previous=current;
        if(sequenceRunning){
            sequenceTime+=dt;const duration=sequence.reduce((a,s)=>a+s[1],0);sequenceTime%=duration;
            let t=sequenceTime;for(const [name,seconds] of sequence){if(t<seconds){current=name;break;}t-=seconds;}
            selectScene();
        }
        if (now>=nextAnalysis || current!==previous || !pipeline.lastResult) {
            const s=observation();drawScene(s);
            output=pipeline.update(s.frame,$('exclude').checked?s.mask:null,now);
            // One observation for the brief flash, even across a delayed tick.
            nextAnalysis=(now-nextAnalysis>1/12 || current!==previous ? now : nextAnalysis)+1/12;
        } else output=pipeline.advance(now);
        drawResult(output,now);
    }
    async function bitmap(file){return createImageBitmap(file);}
    function sampleBitmap(b,width,height){const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d');ctx.drawImage(b,0,0,width,height);return ctx.getImageData(0,0,width,height).data;}
    $('image-file').addEventListener('change',async event=>{
        const file=event.target.files[0];if(!file)return;
        const id=++importId;
        maskId++;
        event.target.value='';
        try{
            const b=await bitmap(file),scale=Math.min(96/b.width,54/b.height),width=Math.max(1,Math.round(b.width*scale)),height=Math.max(1,Math.round(b.height*scale));
            if(id!==importId){b.close();return;}
            imported={name:file.name,aspect:b.width/b.height,frame:{width,height,stride:width*4,format:'rgba8',pixels:sampleBitmap(b,width,height),color:{range:'full',primaries:'bt.709',transfer:'srgb'}},mask:null};b.close();
            sequenceTime=null;sequenceRunning=false;pipeline.reset();$('mask-file').disabled=false;$('mask-file').value='';selectScene();error('');
            $('upload-note').textContent='Image loaded. Add a grayscale foreground mask with the same crop and aspect ratio to exclude characters.';
        }catch(e){if(id===importId)error('Could not open image. '+e.message);}
    });
    $('mask-file').addEventListener('change',async event=>{
        const file=event.target.files[0],target=imported;if(!file||!target)return;
        const id=++maskId;
        event.target.value='';
        try{
            const b=await bitmap(file);
            if(id!==maskId||imported!==target){b.close();return;}
            if(Math.abs(b.width/b.height/target.aspect-1)>.01){b.close();throw new Error('Mask and image must use the same crop and aspect ratio.');}
            const {width,height}=target.frame,bytes=sampleBitmap(b,width,height);b.close();
            const values=new Float32Array(width*height);for(let i=0;i<values.length;i++)values[i]=bytes[i*4]/255;
            if(imported===target){target.mask={width,height,values};pipeline.reset();selectScene();error('');$('upload-note').textContent='Supplied mask loaded. White = character; black = background. Turn on Show mask to check alignment.';}
        }catch(e){if(id===maskId&&imported===target)error('Could not open mask. '+e.message);}
    });
    $('export').addEventListener('click',()=>{
        const a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify(config,null,2)+'\n'],{type:'application/json'}));
        a.href=url;a.download='theater-lighting-tuning.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    });
    applySettings();selectScene();tick();setInterval(tick,28);
})();
