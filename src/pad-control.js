'use strict';
// Same FFFF envelope and motion fields as the hardware-tested empty-belt probe.
const PadControl=(()=>{
 const MIN=1000,MAX=3500,STEP=200,PRESETS=Object.freeze([1500,2000,2500,3000,3500]);
 const validSpeed=val=>Number.isInteger(val)&&val>=MIN&&val<=MAX&&(val-MIN)%100===0;
 function command(kind,seq,milli=0){
   if(!['start','speed','stop'].includes(kind))throw Error('unsupported command');
   const val=kind==='start'?MIN:kind==='stop'?0:milli;
   if(kind==='speed'&&!validSpeed(val))throw Error('out of walking range');
   const wire=BeltProbe.frame(kind==='stop'?'stop':'start',seq);
   const body=wire.subarray(4);
   body[6]=val>>>8;body[7]=val&255;
   if(kind==='speed')body[8]=5;
   body[21]=0;for(let i=1;i<=20;i++)body[21]^=body[i];
   return wire;
 }
 function session(now=()=>performance.now()){
   const MIN_INTERVAL=600, MAX_GAP=1800, MATCH=0.12;
   let phase='idle',last=-Infinity,wireSeq=null,qualified=0,idleSince=Infinity,reading=null,target=MIN,
       queued=null,flightId=null,motionAck=false,issued=-Infinity,deadline=0,serial=0,
       tries=0,stopAt=-Infinity,stopBegan=0,stopAck=false,zero=0,low=Infinity,progress=-Infinity,
       deviation=0,issuedFrom=MIN,note='';
   const active=()=>['starting','walking','adjusting','stopping','fault'].includes(phase);
   const braking=()=>phase==='stopping'||phase==='fault';
   const fresh=()=>!!reading&&now()-last<1600;
   const matches=(speed,milli)=>Math.abs(speed-milli/1000)<=MATCH+1e-8;
   const idleRead=d=>d?.stateBits===0&&d.speed===0;
   const running=d=>d?.stateBits===1&&d.speed>0;
   const resetVotes=()=>{qualified=0;idleSince=Infinity;zero=0;};
   function stop(reason='Stop requested.',allowIdle=false){
     if(phase==='disconnected'||(!active()&&!allowIdle))return false;
     if(!braking()){
       phase='stopping';note=reason;tries=0;zero=0;stopAt=-Infinity;stopAck=false;
       qualified=0;stopBegan=now();low=reading?.speed??Infinity;progress=-Infinity;
       flightId=null;motionAck=false;deviation=0;
     }
     queued=null;
     return true;
   }
   function urgent(reason){
     if(!active())return;
     stop(reason);
     // Keep the first emergency warning until independently verified idle. Warnings
     // must not reset the retry budget or prevent the first available Stop write.
     if(phase!=='fault'){phase='fault';note=reason;}
   }
   function gap(reason){
     resetVotes();
     if(active())urgent(reason);
   }
   function observe(d){
     const t=now();
     if(!d||d.error||d.unit!=='km/h'||d.firmware!==27||d.max!==6||
        !Number.isFinite(d.speed)||d.speed<0||d.speed>d.max||
        !Number.isInteger(d.stateBits)||d.stateBits<0||d.stateBits>3||
        !Number.isInteger(d.seq)||d.seq<0||d.seq>255){
       resetVotes();reading=null;stop('Invalid status. Sending Stop.');return false;
     }
     const previous=wireSeq, delta=previous===null?1:(d.seq-previous+256)%256;
     // A resumed tab may receive a frame before its first timer tick. Detect the
     // old timestamp here as well so observing a late frame cannot hide the gap.
     if(last!==-Infinity&&t-last>MAX_GAP)gap('Live status interrupted. Use the physical power switch now.');
     if(previous!==null&&delta===0){resetVotes();return false;}
     if(previous!==null&&delta!==1){
       gap('Status sequence interrupted. Use the physical power switch now.');
       // Backwards/out-of-order packets are not a new baseline (nor fresh).
       // Recovery after a device counter reset requires a new connection.
       if(delta>127)return false;
     }
     wireSeq=d.seq;
     if(last!==-Infinity&&t-last<MIN_INTERVAL){
       // Batched notifications cannot prove multiple independent idle samples.
       resetVotes();
       if(queued||(!idleRead(d)&&phase==='idle'))stop('Unexpected timing or state. Sending Stop.',true);
       return false;
     }
     last=t;reading=d;
     if(phase==='idle'){
       if(idleRead(d)){if(qualified===0)idleSince=t;qualified=Math.min(5,qualified+1);}
       else {qualified=0;stop('Unexpected motion or state. Sending Stop.',true);}
     }else if(braking()){
       if(stopAck&&t>stopAt&&idleRead(d)){
         if(++zero>=2){phase='idle';qualified=0;target=MIN;note='Stop confirmed: 0.00 km/h.';}
       }else{
         zero=0;
         if(phase==='stopping'&&tries&&d.stateBits===0&&d.speed<low-0.025){
           low=d.speed;progress=t;note='Belt slowing. Waiting for zero.';
         }
       }
     }else{
       if(d.speed>MAX/1000+0.05){stop('Unexpected speed. Sending Stop.');return true;}
       if(queued){
         if(queued.kind==='start'?!idleRead(d):(!running(d)||!matches(d.speed,queued.from))){
           stop('Device changed before command. Sending Stop.');return true;
         }
         return true; // No unissued motion command can be confirmed by telemetry.
       }
       if((phase==='walking'||phase==='adjusting')&&!running(d)){
         stop('Belt no longer reports running. Sending Stop.');return true;
       }
       if(phase==='starting'&&!running(d)&&!idleRead(d)&&!(d.stateBits===3&&d.speed===0)){
         stop('Unexpected starting state. Sending Stop.');return true;
       }
       if((phase==='starting'||phase==='adjusting')&&running(d)&&d.speed>Math.max(issuedFrom,target)/1000+0.4){
         stop('Unexpected speed during change. Sending Stop.');return true;
       }
       if(phase==='walking'){
         if(!matches(d.speed,target)){
           deviation++;
           if(Math.abs(d.speed-target/1000)>0.4||deviation>=2)stop('Speed differs from your setting. Sending Stop.');
           else note='Measured speed differs from your setting. Checking.';
         }else {deviation=0;note='Speed confirmed.';}
       }else if(running(d)&&motionAck&&t>issued&&matches(d.speed,target)){
         phase='walking';deviation=0;note='Speed confirmed.';
       }
     }
     return true;
   }
   function startGate(visible){
     if(!visible)return 'hidden';
     if(phase!=='idle')return phase==='fault'?'fault':'not-idle';
     if(!fresh())return 'no-live-status';
     if(qualified<5||last-idleSince<3000||!idleRead(reading))return 'checking-zero';
     return 'ready';
   }
   function requestStart(visible){
     if(startGate(visible)!=='ready')return false;
     phase='starting';target=MIN;motionAck=false;issued=-Infinity;queued={kind:'start',id:++serial};
     deadline=now()+7000;note='Starting at 1.0 km/h.';return true;
   }
   function adjust(dir,visible){
     if(![-1,1].includes(dir))return false;
     return setSpeed(Math.max(MIN,Math.min(MAX,target+dir*STEP)),visible);
   }
   function preset(value,visible){return PRESETS.includes(value)&&setSpeed(value,visible);}
   function setSpeed(next,visible){
     if(!validSpeed(next)||next===target||!visible||phase!=='walking'||!fresh()||!running(reading)||!matches(reading.speed,target))return false;
     const from=target;target=next;phase='adjusting';motionAck=false;issued=-Infinity;
     queued={kind:'speed',milli:target,from,id:++serial};deadline=now()+4500;note='Waiting for speed confirmation.';return true;
   }
   function tick(visible=true){
     const t=now();
     if(active()&&t-last>MAX_GAP){
       resetVotes();urgent('Live status interrupted. Use the physical power switch now.');
     }else if(['starting','walking','adjusting'].includes(phase)){
       if(!visible)stop('Tab is hidden. Sending Stop.');
       else if(phase!=='walking'&&t>deadline)stop('Change wasn’t confirmed. Sending Stop.');
     }
     if(phase==='stopping'){
       const slowing=(zero>0||t-progress<=2300);
       if(t-stopBegan>13000||(tries>=3&&!slowing&&t-stopAt>2200)){
         urgent('Stop not confirmed. Use the physical power switch now.');
       }
     }
   }
   function next(visible){
     if(braking()&&tries<3&&(tries===0||(now()-stopAt>=900&&!zero&&(phase==='fault'||now()-progress>2300)))){
       tries++;stopAt=now();return {kind:'stop',id:++serial};
     }
     if(!queued)return null;
     const p=queued;queued=null;
     const expected=p.kind==='start'?(phase==='starting'&&qualified>=5&&last-idleSince>=3000&&idleRead(reading)):
         (phase==='adjusting'&&running(reading)&&matches(reading.speed,p.from));
     if(!visible||!fresh()||!expected){stop('Command canceled. Sending Stop.');return next(visible);}
     flightId=p.id;issuedFrom=p.from??MIN;issued=now();return p;
   }
   function writeSettled(p,ok){
     if(!p||phase==='disconnected')return;
     if(!ok){
       if(active())urgent('Bluetooth write failed; Stop is not confirmed. Use the physical power switch now.');
       return;
     }
     if(p.kind==='stop'&&braking()){
       stopAck=true;
       if(phase==='stopping'&&note.startsWith('Stop is waiting'))note='Stop sent. Waiting for zero.';
     }
     if((p.kind==='start'||p.kind==='speed')&&flightId===p.id&&!braking())motionAck=true;
   }
   function blockedStop(){if(phase==='stopping'&&tries===0)note='Stop is waiting for Bluetooth. If the belt is moving, use the physical power switch now.';}
   function lost(){
     note=active()?'Connection lost. Use the physical power switch now.':'Bluetooth disconnected.';
     phase='disconnected';queued=null;reading=null;resetVotes();
   }
   return {observe,requestStart,startGate,adjust,preset,tick,next,stop,lost,fresh,urgent,blockedStop,writeSettled,
     snapshot:()=>({phase,qualified,reading,target,note,active:active(),braking:braking(),stopUnsent:braking()&&tries===0})};
 }
 return {command,session,MIN,MAX,PRESETS};
})();
if(typeof module==='object')module.exports=PadControl;
